/**
 * The hosted server and what every server build must have: sign-in challenges,
 * the caller's token passed on to the API, hints on every tool, the commands,
 * and no tool that reads the host's files.
 */

import assert from 'node:assert/strict'
import type { AddressInfo } from 'node:net'
import { test, type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { OlliClient } from '../src/client.js'
import { createHostedServer } from '../src/hosted.js'
import { COMMANDS } from '../src/prompts.js'
import { buildServer, LOCAL_FILE_TOOLS, SELF_HOSTED_ONLY_TOOLS } from '../src/server.js'

const API = 'http://olli.invalid/v1'
const realFetch = globalThis.fetch

interface ApiCall {
  method: string
  pathname: string
  authorization: string | null
  body: unknown
}

/** Stubs the Olli API; requests to the local hosted server still go out. */
function stubApi(t: TestContext, respond: (call: ApiCall) => Response | undefined = () => undefined) {
  const calls: ApiCall[] = []
  t.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input))
    if (url.hostname !== 'olli.invalid') return realFetch(input, init)
    const call: ApiCall = {
      method: init?.method ?? 'GET',
      pathname: url.pathname,
      authorization: new Headers(init?.headers).get('authorization'),
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    }
    calls.push(call)
    return respond(call) ?? Response.json({ data: [] })
  })
  return calls
}

async function startHosted(t: TestContext) {
  const http = createHostedServer({ publicUrl: 'https://mcp.example.test', apiUrl: API, authServer: 'https://api.example.test' })
  await new Promise<void>((resolve) => http.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise((resolve) => http.close(resolve)))
  return `http://127.0.0.1:${(http.address() as AddressInfo).port}`
}

async function connectLocal(t: TestContext, hosted = false) {
  const server = buildServer(new OlliClient({ accessToken: 'olli_at_test', baseUrl: API }), { hosted })
  const client = new Client({ name: 'test', version: '0' })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverSide), client.connect(clientSide)])
  t.after(() => client.close())
  return client
}

const initialize = {
  jsonrpc: '2.0', id: 1, method: 'initialize',
  params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } },
}
const post = (base: string, headers: Record<string, string> = {}) =>
  realFetch(`${base}/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers },
    body: JSON.stringify(initialize),
  })

test('a request without a token is told where to sign in', async (t) => {
  stubApi(t)
  const base = await startHosted(t)
  const response = await post(base)
  assert.equal(response.status, 401)
  assert.equal(
    response.headers.get('www-authenticate'),
    'Bearer resource_metadata="https://mcp.example.test/.well-known/oauth-protected-resource"',
  )
})

test('a token the API refuses gets an invalid_token challenge', async (t) => {
  const calls = stubApi(t, () => Response.json({ error: {} }, { status: 401 }))
  const base = await startHosted(t)
  const response = await post(base, { Authorization: 'Bearer olli_at_expired' })
  assert.equal(response.status, 401)
  assert.match(response.headers.get('www-authenticate') ?? '', /error="invalid_token"/)
  assert.deepEqual(calls.map((c) => c.pathname), ['/v1/profile'])
})

test('an API outage is not reported as a sign-in failure', async (t) => {
  stubApi(t, () => Response.json({}, { status: 502 }))
  const base = await startHosted(t)
  const response = await post(base, { Authorization: 'Bearer olli_at_ok' })
  assert.equal(response.status, 503)
  assert.equal(response.headers.get('www-authenticate'), null)
})

test('protected resource metadata names this server and the authorization server', async (t) => {
  stubApi(t)
  const base = await startHosted(t)
  for (const path of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
    const body = await (await realFetch(`${base}${path}`)).json()
    assert.equal(body.resource, 'https://mcp.example.test/mcp')
    assert.deepEqual(body.authorization_servers, ['https://api.example.test'])
  }
  assert.equal((await realFetch(`${base}/mcp`)).status, 405)
  assert.equal((await realFetch(`${base}/.well-known/openai-apps-challenge`)).status, 404)
})

test('a signed-in client calls tools with its own token and gets no local-file tools', async (t) => {
  const calls = stubApi(t)
  const base = await startHosted(t)
  const client = new Client({ name: 'test', version: '0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${base}/mcp`), {
      requestInit: { headers: { Authorization: 'Bearer olli_at_person_one' } },
    }),
  )
  t.after(() => client.close())

  const { tools } = await client.listTools()
  const names = new Set(tools.map((tool) => tool.name))
  for (const name of LOCAL_FILE_TOOLS) assert.ok(!names.has(name), `${name} is offered by the hosted server`)
  for (const name of SELF_HOSTED_ONLY_TOOLS) assert.ok(!names.has(name), `${name} is offered by the hosted server`)
  assert.ok(names.has('create_social_post'))
  // Videos reach the Library from the hosted server through an upload address or a public link.
  for (const name of ['upload_asset', 'import_asset_from_url']) assert.ok(names.has(name), `${name} is missing from the hosted server`)
  for (const name of ['create_studio_image', 'generate_studio_template', 'start_agent_run']) {
    assert.ok(names.has(name), `${name} is missing from the hosted server`)
  }

  calls.length = 0
  await client.callTool({ name: 'list_campaigns', arguments: { workspace_id: 'acme' } })
  const forwarded = calls.filter((c) => c.pathname === '/v1/workspaces/acme/campaigns')
  assert.equal(forwarded.length, 1)
  assert.equal(forwarded[0].authorization, 'Bearer olli_at_person_one')
})

test('every tool has a title and explicit hints, and the risky ones ask first', async (t) => {
  stubApi(t)
  const client = await connectLocal(t)
  const { tools } = await client.listTools()
  assert.ok(tools.length > 200)
  for (const tool of tools) {
    const hints = tool.annotations ?? {}
    assert.ok(hints.title, `${tool.name} has no title`)
    for (const hint of ['readOnlyHint', 'destructiveHint', 'openWorldHint'] as const) {
      assert.equal(typeof hints[hint], 'boolean', `${tool.name} has no ${hint}`)
    }
    assert.ok(!(hints.readOnlyHint && hints.destructiveHint), `${tool.name} is both read-only and destructive`)
  }
  const hints = (name: string) => tools.find((tool) => tool.name === name)!.annotations!
  assert.equal(hints('list_campaigns').readOnlyHint, true)
  assert.equal(hints('delete_campaign').destructiveHint, true)
  for (const name of ['create_social_post', 'publish_draft', 'schedule_draft', 'invite_members']) {
    assert.deepEqual(
      [hints(name).readOnlyHint, hints(name).destructiveHint, hints(name).openWorldHint],
      [false, true, true],
      name,
    )
  }
  assert.equal(hints('create_draft').destructiveHint, false)
  for (const name of ['get_figma_connection', 'get_figma_connect_link', 'get_agent_run', 'list_agent_runs']) {
    assert.deepEqual([hints(name).readOnlyHint, hints(name).destructiveHint], [true, false], name)
  }
  assert.equal(hints('disconnect_figma').destructiveHint, true)
  for (const name of ['generate_studio_template', 'create_blank_studio_template', 'import_studio_template_from_figma', 'create_studio_image', 'start_agent_run']) {
    assert.deepEqual([hints(name).readOnlyHint, hints(name).destructiveHint], [false, false], name)
  }
  for (const name of ['update_workspace', 'update_membership', 'update_profile', 'update_studio_template', 'rotate_automation_secret']) {
    assert.equal(hints(name).destructiveHint, true, name)
  }
  for (const tool of tools.filter((tool) => tool.name.startsWith('update_'))) {
    assert.equal(tool.annotations!.destructiveHint, true, tool.name)
  }
  for (const name of ['verify_domain', 'check_short_link_domain']) {
    assert.deepEqual([hints(name).readOnlyHint, hints(name).openWorldHint], [false, true], name)
  }
  for (const name of LOCAL_FILE_TOOLS) assert.ok(tools.some((tool) => tool.name === name), `${name} is missing locally`)
})

test('the commands are offered as prompts and name only tools that exist', async (t) => {
  stubApi(t)
  const client = await connectLocal(t, true)
  const { prompts } = await client.listPrompts()
  assert.deepEqual(prompts.map((p) => p.name).sort(), COMMANDS.map((c) => c.name).sort())

  const tools = new Set((await client.listTools()).tools.map((tool) => tool.name))
  for (const command of COMMANDS) {
    const mentioned = command.steps.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []
    for (const name of mentioned.filter((word) => /^(list|get|create|update|add|invite|choose|generate|improve|suggest|analyze|campaign)_/.test(word))) {
      if (['campaign_id', 'team_ids', 'social_account_ids', 'social_account_id'].includes(name)) continue
      assert.ok(tools.has(name), `${command.name} names ${name}, which the hosted server does not offer`)
    }
  }

  const prompt = await client.getPrompt({ name: 'campaign-from-context', arguments: { source: 'the Atlas launch in Linear' } })
  const text = (prompt.messages[0].content as { text: string }).text
  assert.match(text, /the Atlas launch in Linear/)
  assert.match(text, /create_campaign/)
})

test('invite_members invites each person once with their teams and reports refusals', async (t) => {
  const calls = stubApi(t, (call) => {
    if (call.method !== 'POST') return undefined
    const { email } = (call.body as { invitation: { email: string } }).invitation
    return email.startsWith('full')
      ? Response.json({ error: { code: 'member_limit_reached', message: 'No free seat.' } }, { status: 422 })
      : Response.json({ data: { id: 'i1', attributes: { email } } }, { status: 201 })
  })
  const client = await connectLocal(t)
  const result = await client.callTool({
    name: 'invite_members',
    arguments: {
      workspace_id: 'acme',
      people: [
        { email: 'ana@example.com', team_ids: ['t1'] },
        { email: 'ANA@example.com' },
        { email: 'full@example.com', role: 'admin' },
      ],
    },
  })
  const summary = JSON.parse((result.content as { text: string }[])[0].text)
  assert.equal(summary.invited_count, 1)
  assert.deepEqual(summary.failed, [{ email: 'full@example.com', reason: 'No free seat.' }])
  assert.ok(!result.isError)
  assert.deepEqual(calls.map((c) => c.body), [
    { invitation: { email: 'ana@example.com', role: 'member', team_ids: ['t1'] } },
    { invitation: { email: 'full@example.com', role: 'admin', team_ids: [] } },
  ])
})

test('choose_social_accounts links the picker and returns the accounts as data', async (t) => {
  stubApi(t, () =>
    Response.json({
      data: [{ id: 'a1', platform: 'linkedin', account_type: 'organization', name: 'Acme', needs_reconnect: false, external_id: 'x' }],
    }),
  )
  const client = await connectLocal(t, true)
  const tool = (await client.listTools()).tools.find((item) => item.name === 'choose_social_accounts')!
  const uri = (tool._meta as { ui: { resourceUri: string } }).ui.resourceUri
  const resource = await client.readResource({ uri })
  assert.equal(resource.contents[0].mimeType, 'text/html;profile=mcp-app')
  const html = resource.contents[0].text as string
  assert.match(html, /ui\/initialize/)
  assert.ok(!/(src|href)=["']https?:/.test(html), 'the picker loads something from another site')

  const result = await client.callTool({ name: 'choose_social_accounts', arguments: { workspace_id: 'acme' } })
  assert.deepEqual(result.structuredContent, {
    workspace_id: 'acme',
    accounts: [{ id: 'a1', platform: 'linkedin', account_type: 'organization', name: 'Acme', needs_reconnect: false }],
  })
})
