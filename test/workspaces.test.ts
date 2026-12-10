/**
 * Checks the tools that change company settings. update_workspace and
 * upload_workspace_logo together offer what PATCH /v1/workspaces/:id permits
 * (workspace_update_params in olli-social-app). The API drops anything else and
 * still answers 200. Fetch is stubbed, so nothing leaves the process.
 */

import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test, type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { OlliClient } from '../src/client.js'
import { registerWorkspaceTools } from '../src/tools/workspaces.js'

interface JsonSchema {
  additionalProperties?: boolean
  properties?: Record<string, JsonSchema>
  items?: JsonSchema
}

/** workspace_update_params, less logo_attachment, which upload_workspace_logo sends. */
const PERMITTED = ['company_size', 'description', 'domain', 'industry', 'name', 'settings', 'time_zone']
const PERMITTED_SETTINGS = ['ai_instructions', 'brand_block_list', 'brand_voice', 'common_misspellings']
const PERMITTED_MISSPELLING = ['correct', 'wrong']

async function connect(t: TestContext) {
  const requests: { method: string; pathname: string; body: unknown }[] = []
  const headers: Record<string, string>[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    headers.push(init.headers as Record<string, string>)
    requests.push({
      method: init.method ?? 'GET',
      pathname: new URL(url).pathname,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
    })
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
  process.env.OLLI_API_KEY = 'test-key'
  process.env.OLLI_BASE_URL = 'http://olli.invalid/v1'

  const server = new McpServer({ name: 'olli-workspace-check', version: '0' })
  registerWorkspaceTools(server, new OlliClient())
  const mcp = new Client({ name: 'olli-workspace-check', version: '0' })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverSide), mcp.connect(clientSide)])
  t.after(() => mcp.close())
  return { mcp, requests, headers }
}

const keys = (schema: JsonSchema | undefined) => Object.keys(schema?.properties ?? {}).sort()

test('update_workspace offers exactly the parameters the API permits', async (t) => {
  const { mcp } = await connect(t)
  const { tools } = await mcp.listTools()
  const schema = tools.find((tool) => tool.name === 'update_workspace')?.inputSchema as JsonSchema

  assert.deepEqual(keys(schema), [...PERMITTED, 'workspace_id'].sort())
  const settings = schema.properties?.settings
  assert.deepEqual(keys(settings), PERMITTED_SETTINGS)
  assert.deepEqual(keys(settings?.properties?.common_misspellings.items), PERMITTED_MISSPELLING)
})

test('update_workspace sends the permitted parameters under workspace', async (t) => {
  const { mcp, requests } = await connect(t)
  const workspace = {
    name: 'Olli Demo',
    description: 'Demo workspace',
    domain: 'example.com',
    industry: 'Software',
    company_size: '11-50',
    time_zone: 'Europe/London',
    settings: {
      ai_instructions: 'Write in plain English.',
      brand_voice: 'Friendly and direct.',
      common_misspellings: [{ wrong: 'Oli', correct: 'olli' }],
      brand_block_list: ['synergy'],
    },
  }

  const result = await mcp.callTool({
    name: 'update_workspace',
    arguments: { workspace_id: 'olli-demo', ...workspace },
  })

  assert.ok(!result.isError, JSON.stringify(result.content))
  assert.deepEqual(requests, [{ method: 'PATCH', pathname: '/v1/workspaces/olli-demo', body: { workspace } }])
})

// The API changes only the settings keys it receives, and an empty value clears
// one, so the tool must neither fill in missing keys nor strip empty ones.
test('update_workspace sends only the settings keys given, empty values included', async (t) => {
  const { mcp, requests } = await connect(t)
  const updates = [{ ai_instructions: '' }, { brand_voice: '' }, { brand_block_list: [] }, { common_misspellings: [] }]

  for (const settings of updates) {
    const result = await mcp.callTool({ name: 'update_workspace', arguments: { workspace_id: 'olli-demo', settings } })
    assert.ok(!result.isError, JSON.stringify(result.content))
  }

  assert.deepEqual(
    requests.map((request) => request.body),
    updates.map((settings) => ({ workspace: { settings } })),
  )
})

test('update_workspace rejects input the API would drop, without sending a request', async (t) => {
  const { mcp, requests } = await connect(t)
  const dropped = {
    website_url: { website_url: 'https://example.com' },
    brand_voice: { brand_voice: 'Friendly' },
    'settings.default_member_role': { settings: { default_member_role: 'admin' } },
    'settings.common_misspellings[].note': {
      settings: { common_misspellings: [{ wrong: 'Oli', correct: 'olli', note: 'x' }] },
    },
  }

  for (const [label, args] of Object.entries(dropped)) {
    // A permitted field alongside it must not let the call through.
    const result = await mcp.callTool({
      name: 'update_workspace',
      arguments: { workspace_id: 'olli-demo', name: 'Olli Demo', ...args },
    })
    assert.ok(result.isError, `${label} was accepted`)
  }

  assert.deepEqual(requests, [])
})

/** Writes the files to a temporary directory that is removed after the test. */
async function writeFiles(t: TestContext, files: Record<string, string | Buffer>) {
  const dir = await mkdtemp(join(tmpdir(), 'olli-logo-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  for (const [name, content] of Object.entries(files)) await writeFile(join(dir, name), content)
  return dir
}

const bytes = (latin1: string) => Buffer.from(latin1, 'latin1')
const PNG = bytes('\x89PNG\r\n\x1a\n-pixels')

test('upload_workspace_logo sends each image type as workspace[logo_attachment]', async (t) => {
  const { mcp, requests, headers } = await connect(t)
  const images = [
    { content: PNG, type: 'image/png', filename: 'logo.png' },
    { content: bytes('\xff\xd8\xff\xe0-pixels'), type: 'image/jpeg', filename: 'logo.jpg' },
    { content: bytes('GIF89a-pixels'), type: 'image/gif', filename: 'logo.gif' },
    { content: bytes('RIFF\x10\x00\x00\x00WEBPVP8 '), type: 'image/webp', filename: 'logo.webp' },
  ]
  // The names say nothing about the type: it comes from the content.
  const dir = await writeFiles(t, Object.fromEntries(images.map((image, i) => [`brand ${i}`, image.content])))

  for (const [i, image] of images.entries()) {
    const result = await mcp.callTool({
      name: 'upload_workspace_logo',
      arguments: { workspace_id: 'olli-demo', file_path: join(dir, `brand ${i}`) },
    })
    assert.ok(!result.isError, JSON.stringify(result.content))

    const { method, pathname, body } = requests[i]
    assert.deepEqual([method, pathname], ['PATCH', '/v1/workspaces/olli-demo'])
    assert.ok(body instanceof FormData)
    assert.deepEqual([...body.keys()], ['workspace[logo_attachment]'])
    const file = body.get('workspace[logo_attachment]') as File
    assert.deepEqual([file.name, file.type], [image.filename, image.type])
    assert.deepEqual(Buffer.from(await file.arrayBuffer()), image.content)
    // fetch has to set the multipart Content-Type, with its boundary.
    assert.deepEqual(Object.keys(headers[i]), ['X-API-Key'])
  }
})

test('upload_workspace_logo refuses what is not a local image, without sending a request', async (t) => {
  const { mcp, requests } = await connect(t)
  const dir = await writeFiles(t, {
    'secrets.png': 'OLLI_API_KEY=olli_sk_secret',
    'vector.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
    'empty.png': '',
    'huge.png': Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]),
  })
  const refused = {
    'secrets.png': /not a PNG, JPEG, GIF or WebP/,
    'vector.svg': /not a PNG, JPEG, GIF or WebP/,
    'empty.png': /not a PNG, JPEG, GIF or WebP/,
    'huge.png': /larger than 5 MB/,
    'missing.png': /No readable file/,
    '.': /No readable file/,
  }
  const cases = Object.entries(refused).map(([name, message]) => [join(dir, name), message] as const)
  cases.push(['logo.png', /absolute path/])

  for (const [file_path, message] of cases) {
    const result = await mcp.callTool({ name: 'upload_workspace_logo', arguments: { workspace_id: 'olli-demo', file_path } })
    const text = JSON.stringify(result.content)
    assert.ok(result.isError, `${file_path} was accepted`)
    assert.match(text, message)
    assert.ok(!text.includes(dir), 'the error names the local path')
  }

  assert.deepEqual(requests, [])
})

test('create_domain_verification takes no domain, which the API would ignore', async (t) => {
  const { mcp, requests } = await connect(t)

  const rejected = await mcp.callTool({
    name: 'create_domain_verification',
    arguments: { workspace_id: 'olli-demo', domain: 'example.org' },
  })
  assert.ok(rejected.isError)
  assert.deepEqual(requests, [])

  const result = await mcp.callTool({ name: 'create_domain_verification', arguments: { workspace_id: 'olli-demo' } })
  assert.ok(!result.isError, JSON.stringify(result.content))
  assert.deepEqual(requests, [{ method: 'POST', pathname: '/v1/workspaces/olli-demo/domain_verification', body: {} }])
})
