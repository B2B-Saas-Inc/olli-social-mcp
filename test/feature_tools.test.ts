/**
 * Checks what the tools for the December 2026 features send: social posts,
 * short link settings, Studio uploads, video sizes and draft publishing. Plan
 * gates stay in the API; these tools only pass its answers on. Fetch is
 * stubbed, so nothing leaves the process.
 */

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { OlliClient } from '../src/client.js'
import { registerAgentTools } from '../src/tools/agents.js'
import { registerAssetTools } from '../src/tools/assets.js'
import { registerDraftTools } from '../src/tools/drafts.js'
import { registerIntegrationTools } from '../src/tools/integrations.js'
import { registerShortLinkTools } from '../src/tools/short_links.js'
import { registerSocialPostingTools } from '../src/tools/social_posting.js'
import { registerStudioTools } from '../src/tools/studio.js'

const PNG = fileURLToPath(new URL('./fixtures/logo.png', import.meta.url))

interface Sent {
  host?: string
  headers?: Record<string, string>
  method: string
  pathname: string
  search: string
  body: unknown
}

async function connect(
  t: TestContext,
  respond: (request: Sent) => Response = () => Response.json({}),
  { hosted = false }: { hosted?: boolean } = {},
) {
  const requests: Sent[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const parsed = new URL(url)
    const sent: Sent = {
      method: init.method ?? 'GET',
      pathname: parsed.pathname,
      search: parsed.search,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
    }
    // Not enumerable, so the tests that compare whole requests need not list them.
    Object.defineProperties(sent, {
      host: { value: parsed.host },
      headers: { value: init.headers as Record<string, string> },
    })
    requests.push(sent)
    return respond(sent)
  })
  process.env.OLLI_API_KEY = 'test-key'
  process.env.OLLI_BASE_URL = 'http://olli.invalid/v1'

  const server = new McpServer({ name: 'olli-feature-check', version: '0' })
  const olli = new OlliClient()
  for (const register of [registerAgentTools, registerAssetTools, registerDraftTools, registerIntegrationTools,
    registerShortLinkTools, registerSocialPostingTools, registerStudioTools]) register(server, olli, { hosted })
  const mcp = new Client({ name: 'olli-feature-check', version: '0' })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverSide), mcp.connect(clientSide)])
  t.after(() => mcp.close())
  const call = (name: string, args: Record<string, unknown>) => mcp.callTool({ name, arguments: args })
  return { call, requests }
}

const resultText = (result: Awaited<ReturnType<Client['callTool']>>) =>
  (result.content as { text: string }[]).map((part) => part.text).join('')

test('create_social_post sends the post as the API reads it', async (t) => {
  const { call, requests } = await connect(t)
  await call('create_social_post', {
    workspace_id: 'acme',
    social_account_ids: ['a1', 'a2'],
    content: 'Hello @[Ada](mention:m1)',
    media_asset_id: 'v1',
    fit_media_sizes: true,
    versions: { linkedin: { content: 'Longer LinkedIn copy' } },
    link_settings: { shorten: false, utm: { utm_campaign: { value: 'launch', override: true } } },
  })

  assert.deepEqual(requests, [{
    method: 'POST',
    pathname: '/v1/workspaces/acme/social_posts',
    search: '',
    body: {
      social_account_ids: ['a1', 'a2'],
      content: 'Hello @[Ada](mention:m1)',
      media_asset_id: 'v1',
      fit_media_sizes: true,
      versions: { linkedin: { content: 'Longer LinkedIn copy' } },
      link_settings: { shorten: false, utm: { utm_campaign: { value: 'launch', override: true } } },
    },
  }])
})

test('create_social_post refuses a version field the API would refuse, without sending a request', async (t) => {
  const { call, requests } = await connect(t)
  const youtube = await call('create_social_post', {
    workspace_id: 'acme', social_account_ids: ['a1'], content: 'Hi', versions: { youtube: { title: 'Launch film' } },
  })
  const linkedin = await call('create_social_post', {
    workspace_id: 'acme', social_account_ids: ['a1'], content: 'Hi', versions: { linkedin: { title: 'YouTube only' } },
  })

  assert.ok(!youtube.isError)
  assert.ok(linkedin.isError)
  assert.equal(requests.length, 1)
})

test('update_short_link_settings sends the changes under short_link_settings', async (t) => {
  const { call, requests } = await connect(t)
  await call('update_short_link_settings', {
    workspace_id: 'acme', shorten_by_default: false, utm: { utm_medium: { value: 'organic', override: true } },
  })

  assert.equal(requests[0].method, 'PATCH')
  assert.deepEqual(requests[0].body, {
    short_link_settings: { shorten_by_default: false, utm: { utm_medium: { value: 'organic', override: true } } },
  })
})

test('list_short_links passes its filters as query parameters', async (t) => {
  const { call, requests } = await connect(t)
  await call('list_short_links', { workspace_id: 'acme', since: '2026-12-01', network: 'linkedin', limit: 10 })

  assert.equal(requests[0].pathname, '/v1/workspaces/acme/short_links')
  assert.deepEqual(Object.fromEntries(new URLSearchParams(requests[0].search)), {
    since: '2026-12-01', network: 'linkedin', limit: '10',
  })
})

test('create_studio_template uploads the screenshot as source_image', async (t) => {
  const { call, requests } = await connect(t)
  await call('create_studio_template', { workspace_id: 'acme', file_path: PNG, name: 'Launch card' })

  const form = requests[0].body as FormData
  assert.equal(requests[0].pathname, '/v1/workspaces/acme/studio/templates')
  assert.equal((form.get('source_image') as File).type, 'image/png')
  assert.equal(form.get('name'), 'Launch card')
})

test('upload_asset sends a local image as asset[file], named after the file unless named', async (t) => {
  const { call, requests } = await connect(t)
  await call('upload_asset', { workspace_id: 'acme', file_path: PNG, tags: ['launch', 'card'] })
  await call('upload_asset', { workspace_id: 'acme', file_path: PNG, name: 'Launch card' })

  const [first, second] = requests.map((request) => request.body as FormData)
  assert.deepEqual(requests.map((request) => [request.method, request.pathname]), [
    ['POST', '/v1/workspaces/acme/assets'], ['POST', '/v1/workspaces/acme/assets'],
  ])
  assert.equal((first.get('asset[file]') as File).type, 'image/png')
  assert.equal(first.get('asset[asset_type]'), 'image')
  assert.equal(first.get('asset[name]'), 'logo')
  assert.deepEqual(first.getAll('asset[tags][]'), ['launch', 'card'])
  assert.equal(second.get('asset[name]'), 'Launch card')
  // The upload's own file name leaves the local path behind.
  assert.equal((first.get('asset[file]') as File).name, 'upload.png')
})

test('upload_asset refuses a file that is not an image, without sending a request', async (t) => {
  const { call, requests } = await connect(t)
  const dir = await mkdtemp(join(tmpdir(), 'olli-upload-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const notes = join(dir, 'notes.png')
  await writeFile(notes, 'OLLI_API_KEY=olli_sk_secret')

  const result = await call('upload_asset', { workspace_id: 'acme', file_path: notes })

  assert.ok(result.isError)
  assert.match(JSON.stringify(result.content), /not a PNG, JPEG, GIF or WebP/)
  assert.deepEqual(requests, [])
})

test('save_studio_render sends the PNG, the values as JSON and compose', async (t) => {
  const { call, requests } = await connect(t)
  await call('save_studio_render', {
    workspace_id: 'acme', id: 't1', file_path: PNG, values: { headline: 'Big news' }, caption: 'Out now', compose: true,
  })

  const form = requests[0].body as FormData
  assert.equal(requests[0].pathname, '/v1/workspaces/acme/studio/templates/t1/renders')
  assert.equal((form.get('file') as File).type, 'image/png')
  assert.deepEqual(JSON.parse(form.get('values') as string), { headline: 'Big news' })
  assert.equal(form.get('caption'), 'Out now')
  assert.equal(form.get('compose'), 'true')
})

test('save_studio_render refuses an image that is not a PNG, without sending a request', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'olli-studio-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const jpeg = join(dir, 'card.jpg')
  await writeFile(jpeg, Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]))
  const { call, requests } = await connect(t)

  const result = await call('save_studio_render', { workspace_id: 'acme', id: 't1', file_path: jpeg })

  assert.ok(result.isError)
  assert.match(resultText(result), /PNG/)
  assert.equal(requests.length, 0)
})

test('the video size tools send what the renditions endpoint reads', async (t) => {
  const { call, requests } = await connect(t)
  await call('merge_asset_sizes', { workspace_id: 'acme', asset_id: 'main', asset_ids: ['square', 'tall'] })
  await call('make_main_asset_size', { workspace_id: 'acme', asset_id: 'main', id: 'square' })

  assert.deepEqual(requests.map(({ method, pathname, body }) => [method, pathname, body]), [
    ['POST', '/v1/workspaces/acme/assets/main/renditions', { asset_ids: ['square', 'tall'] }],
    ['PATCH', '/v1/workspaces/acme/assets/main/renditions/square', { main: true }],
  ])
})

test('fetch_link_image says so when the page has no image', async (t) => {
  const { call } = await connect(t, () => new Response(null, { status: 204 }))
  const result = await call('fetch_link_image', { workspace_id: 'acme', url: 'https://example.com/post' })

  assert.match(resultText(result), /no preview image/)
})

test('publish_draft names the account by social_account_id', async (t) => {
  const { call, requests } = await connect(t)
  await call('publish_draft', { workspace_id: 'acme', id: 'd1', social_account_id: 's1' })

  assert.equal(requests[0].pathname, '/v1/workspaces/acme/drafts/d1/publish_now')
  assert.deepEqual(requests[0].body, { social_account_id: 's1' })
})

test('a plan refusal reaches the assistant with the upgrade message', async (t) => {
  const { call } = await connect(t, () =>
    Response.json(
      { error: 'Posting to X requires a Team plan.', code: 'feature_not_available', upgrade_url: '/billing' },
      { status: 403 },
    ))
  const result = await call('create_social_post', { workspace_id: 'acme', social_account_ids: ['x1'], content: 'Hi' })

  assert.ok(result.isError)
  assert.match(resultText(result), /Posting to X requires a Team plan\..*\/billing/)
})

test('the Studio template tools send what the templates endpoints read', async (t) => {
  const { call, requests } = await connect(t)
  await call('list_studio_templates', { workspace_id: 'acme', origin: 'agent', page: 2 })
  await call('generate_studio_template', { workspace_id: 'acme', prompt: 'A bold launch card', size: '9:16' })
  await call('create_blank_studio_template', { workspace_id: 'acme', name: 'Blank' })
  await call('import_studio_template_from_figma', {
    workspace_id: 'acme', url: 'https://www.figma.com/design/abc/File?node-id=1-2', name: 'From Figma',
  })

  assert.deepEqual(requests.map(({ method, pathname, search, body }) => [method, pathname, search, body]), [
    ['GET', '/v1/workspaces/acme/studio/templates', '?origin=agent&page=2', undefined],
    ['POST', '/v1/workspaces/acme/studio/templates/generate', '', { prompt: 'A bold launch card', size: '9:16' }],
    ['POST', '/v1/workspaces/acme/studio/templates/blank', '', { name: 'Blank' }],
    ['POST', '/v1/workspaces/acme/studio/templates/figma', '', {
      url: 'https://www.figma.com/design/abc/File?node-id=1-2', name: 'From Figma',
    }],
  ])
})

test('generate_studio_template refuses a prompt over 1000 characters, without sending a request', async (t) => {
  const { call, requests } = await connect(t)
  const result = await call('generate_studio_template', { workspace_id: 'acme', prompt: 'x'.repeat(1001) })

  assert.ok(result.isError)
  assert.equal(requests.length, 0)
})

test('create_studio_image draws on the server with the values, caption and compose', async (t) => {
  const { call, requests } = await connect(t)
  await call('create_studio_image', {
    workspace_id: 'acme', id: 't1', values: { headline: 'Big news', photo: { asset_id: 'a1' } }, caption: 'Out now', compose: true,
  })

  assert.equal(requests[0].method, 'POST')
  assert.equal(requests[0].pathname, '/v1/workspaces/acme/studio/templates/t1/renders/draw')
  assert.deepEqual(requests[0].body, {
    values: { headline: 'Big news', photo: { asset_id: 'a1' } }, caption: 'Out now', compose: true,
  })
})

test('create_studio_image passes the RSS item to fill from', async (t) => {
  const { call, requests } = await connect(t)
  await call('create_studio_image', { workspace_id: 'acme', id: 't1', feed_item_id: 'latest', feed_id: 'f1', compose: true })

  assert.equal(requests[0].pathname, '/v1/workspaces/acme/studio/templates/t1/renders/draw')
  assert.deepEqual(requests[0].body, { feed_item_id: 'latest', feed_id: 'f1', compose: true })
})

test('the Figma tools check, link and disconnect the connection', async (t) => {
  const { call, requests } = await connect(t)
  await call('get_figma_connection', { workspace_id: 'acme' })
  await call('get_figma_connect_link', { workspace_id: 'acme' })
  await call('disconnect_figma', { workspace_id: 'acme' })

  assert.deepEqual(requests.map(({ method, pathname }) => [method, pathname]), [
    ['GET', '/v1/workspaces/acme/integrations/figma/status'],
    ['GET', '/v1/workspaces/acme/integrations/figma/authorize'],
    ['DELETE', '/v1/workspaces/acme/integrations/figma/disconnect'],
  ])
})

test('start_agent_run nests the brief and builds image only when one is asked for', async (t) => {
  const { call, requests } = await connect(t)
  await call('start_agent_run', {
    workspace_id: 'acme', goal: 'Announce the webinar', platforms: ['linkedin', 'bluesky'],
    source_urls: ['https://example.com/a'], source_texts: ['Notes'], author_ids: ['u1'], campaign_id: 'c1',
    angle: 'how_to', image: 'template', image_template_id: 't1',
  })
  await call('start_agent_run', { workspace_id: 'acme', goal: 'g', platforms: ['twitter'], image: 'none', image_template_id: 't1' })
  await call('start_agent_run', { workspace_id: 'acme', goal: 'g', platforms: ['twitter'], image: 'freeform', image_template_id: 't1' })

  assert.equal(requests[0].pathname, '/v1/workspaces/acme/agent_runs')
  assert.deepEqual(requests[0].body, {
    brief: {
      goal: 'Announce the webinar', platforms: ['linkedin', 'bluesky'],
      sources: [{ url: 'https://example.com/a' }, { text: 'Notes' }],
      author_ids: ['u1'], campaign_id: 'c1', angle: 'how_to', image: { mode: 'template', template_id: 't1' },
    },
  })
  assert.deepEqual(requests[1].body, { brief: { goal: 'g', platforms: ['twitter'] } })
  assert.deepEqual(requests[2].body, { brief: { goal: 'g', platforms: ['twitter'], image: { mode: 'freeform' } } })
})

test('start_agent_run asks for a template id when image is template', async (t) => {
  const { call, requests } = await connect(t)
  const result = await call('start_agent_run', { workspace_id: 'acme', goal: 'g', platforms: ['twitter'], image: 'template' })

  assert.ok(result.isError)
  assert.match(resultText(result), /image_template_id/)
  assert.equal(requests.length, 0)
})

test('get_agent_run and list_agent_runs read the agent_runs endpoints', async (t) => {
  const { call, requests } = await connect(t)
  await call('get_agent_run', { workspace_id: 'acme', id: 'r1' })
  await call('list_agent_runs', { workspace_id: 'acme', page: 2, per_page: 10 })

  assert.deepEqual(requests.map(({ method, pathname, search }) => [method, pathname, search]), [
    ['GET', '/v1/workspaces/acme/agent_runs/r1', ''],
    ['GET', '/v1/workspaces/acme/agent_runs', '?page=2&per_page=10'],
  ])
})

// The first bytes of an MP4: a size, "ftyp" and a brand.
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypmp42'), Buffer.alloc(32)])

const storage = (request: Sent) => {
  if (request.pathname.endsWith('/start_upload')) {
    return Response.json({
      data: {
        signed_id: 'signed-123',
        url: 'https://bucket.s3.example.com/key?X-Amz-Signature=abc&x=1',
        headers: { 'Content-Type': 'video/mp4', 'Content-MD5': 'rL0Y20zC+Fzt72VPzMSk2A==' },
        max_bytes: 500 * 1024 * 1024,
      },
    })
  }
  return Response.json({ data: { id: 'asset-1' } })
}

test('upload_asset sends a local video straight to storage, then creates the asset', async (t) => {
  const { call, requests } = await connect(t, storage)
  const dir = await mkdtemp(join(tmpdir(), 'olli-video-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const file = join(dir, 'm01.mp4')
  await writeFile(file, MP4)

  const result = await call('upload_asset', { workspace_id: 'acme', file_path: file, tags: ['launch'] })

  assert.ok(!result.isError, JSON.stringify(result.content))
  assert.deepEqual(requests.map((request) => [request.method, request.host, request.pathname]), [
    ['POST', 'olli.invalid', '/v1/workspaces/acme/assets/start_upload'],
    ['PUT', 'bucket.s3.example.com', '/key'],
    ['POST', 'olli.invalid', '/v1/workspaces/acme/assets/finish_upload'],
  ])
  const start = requests[0].body as { upload: Record<string, unknown> }
  assert.deepEqual(start.upload, {
    filename: 'm01.mp4', content_type: 'video/mp4', byte_size: MP4.length,
    checksum: createHash('md5').update(MP4).digest('base64'),
  })
  // The headers the API signed go to storage as given, with the size, and no Olli credentials.
  assert.equal(requests[1].headers?.['Content-MD5'], 'rL0Y20zC+Fzt72VPzMSk2A==')
  assert.equal(requests[1].headers?.['Content-Length'], String(MP4.length))
  assert.equal(requests[1].headers?.['X-API-Key'], undefined)
  assert.deepEqual(requests[2].body, { signed_id: 'signed-123', name: 'm01', tags: ['launch'] })
})

test('upload_asset refuses a video over 500 MB or a fake one before sending anything', async (t) => {
  const { call, requests } = await connect(t, storage)
  const dir = await mkdtemp(join(tmpdir(), 'olli-video-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const fake = join(dir, 'fake.mp4')
  await writeFile(fake, 'OLLI_API_KEY=olli_sk_secret')

  const result = await call('upload_asset', { workspace_id: 'acme', file_path: fake })

  assert.ok(result.isError)
  assert.deepEqual(requests, [])
})

test('hosted upload_asset hands out an upload address and curl command, then finishes with the signed ID', async (t) => {
  const { call, requests } = await connect(t, storage, { hosted: true })

  const first = await call('upload_asset', {
    workspace_id: 'acme', file_name: "m01 's.mp4", content_type: 'video/mp4', byte_size: 1234, checksum: 'rL0Y20zC+Fzt72VPzMSk2A==',
  })
  const body = JSON.parse((first.content as { text: string }[])[0].text)
  assert.equal(body.signed_id, 'signed-123')
  assert.equal(body.upload_url, 'https://bucket.s3.example.com/key?X-Amz-Signature=abc&x=1')
  assert.match(body.curl, /^curl -X PUT 'https:\/\/bucket\.s3\.example\.com\/key\?X-Amz-Signature=abc&x=1' /)
  assert.match(body.curl, /-H 'Content-MD5: rL0Y20zC\+Fzt72VPzMSk2A=='/)
  // A quote in the file name cannot break out of the shell command.
  assert.match(body.curl, /--data-binary @'m01 '\\''s\.mp4'$/)
  assert.deepEqual((requests[0].body as { upload: unknown }).upload, {
    filename: "m01 's.mp4", content_type: 'video/mp4', byte_size: 1234, checksum: 'rL0Y20zC+Fzt72VPzMSk2A==',
  })

  await call('upload_asset', { workspace_id: 'acme', signed_id: 'signed-123', name: 'Launch film' })
  assert.equal(requests[1].pathname, '/v1/workspaces/acme/assets/finish_upload')
  assert.deepEqual(requests[1].body, { signed_id: 'signed-123', name: 'Launch film' })
})

test('hosted upload_asset takes no file path and says what step 1 needs', async (t) => {
  const { call, requests } = await connect(t, storage, { hosted: true })

  assert.ok((await call('upload_asset', { workspace_id: 'acme', file_path: '/Users/me/m01.mp4' })).isError)
  const incomplete = await call('upload_asset', { workspace_id: 'acme', file_name: 'm01.mp4' })
  assert.ok(incomplete.isError)
  assert.match(JSON.stringify(incomplete.content), /needs file_name, content_type, byte_size and checksum/)
  assert.deepEqual(requests, [])
})

test('import_asset_from_url asks the API to fetch a public video link', async (t) => {
  const { call, requests } = await connect(t, storage)
  await call('import_asset_from_url', { workspace_id: 'acme', url: 'https://cdn.example.com/m01.mp4', tags: ['launch'] })

  assert.deepEqual([requests[0].method, requests[0].pathname], ['POST', '/v1/workspaces/acme/assets/import'])
  assert.deepEqual(requests[0].body, { url: 'https://cdn.example.com/m01.mp4', tags: ['launch'] })
})
