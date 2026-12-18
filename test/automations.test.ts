/**
 * Checks what the automation tools send and how they are annotated (app spec
 * 12.2, 13.2, 13.3). Roles, the module gate and the run steps are the API's.
 * Fetch is stubbed, so nothing leaves the process.
 */

import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { OlliClient } from '../src/client.js'
import { registerAutomationTools } from '../src/tools/automations.js'

interface Sent {
  method: string
  path: string
  body: unknown
}

async function connect(t: TestContext) {
  const requests: Sent[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const parsed = new URL(url)
    requests.push({
      method: init.method ?? 'GET',
      path: parsed.pathname + parsed.search,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    })
    if (init.method === 'DELETE') return new Response(null, { status: 204 })
    if (parsed.pathname.endsWith('/not-ready/enable')) {
      return Response.json(
        { error: { code: 'AUTOMATION_NOT_READY', message: 'Choose a Studio template.', details: ['Choose a Studio template.'] } },
        { status: 422 },
      )
    }
    if (parsed.pathname.endsWith('/member/disable')) {
      return Response.json({ error: { code: 'FORBIDDEN', message: 'You are not allowed to do that.' } }, { status: 403 })
    }
    return Response.json({})
  })
  process.env.OLLI_API_KEY = 'test-key'
  process.env.OLLI_BASE_URL = 'http://olli.invalid/v1'

  const server = new McpServer({ name: 'olli-automation-check', version: '0' })
  registerAutomationTools(server, new OlliClient())
  const mcp = new Client({ name: 'olli-automation-check', version: '0' })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverSide), mcp.connect(clientSide)])
  t.after(() => mcp.close())
  return { mcp, requests, call: (name: string, args: Record<string, unknown>) => mcp.callTool({ name, arguments: args }) }
}

test('the automation tools reach the endpoints of spec 12.2', async (t) => {
  const { call, requests } = await connect(t)
  const base = '/v1/workspaces/acme/automations'
  const steps = {
    name: 'Blog article to scheduled post',
    trigger_type: 'rss_item',
    rss_feed_id: 'f1',
    studio_template_id: 's1',
    campaign_id: 'c1',
    prompt_mode: 'rotate',
    social_account_ids: ['a1', 'a2'],
    schedule_mode: 'next_open_slot',
    hold_for_approval: false,
  }
  await call('list_automations', { workspace_id: 'acme' })
  await call('get_automation', { workspace_id: 'acme', automation_id: 'u1' })
  await call('create_automation', { workspace_id: 'acme', ...steps })
  await call('update_automation', { workspace_id: 'acme', automation_id: 'u1', hold_for_approval: true, field_map: { title: 'headline' } })
  await call('enable_automation', { workspace_id: 'acme', automation_id: 'u1' })
  await call('disable_automation', { workspace_id: 'acme', automation_id: 'u1' })
  await call('test_automation', { workspace_id: 'acme', automation_id: 'u1' })
  await call('list_automation_runs', { workspace_id: 'acme', automation_id: 'u1', per_page: 10 })
  await call('rotate_automation_secret', { workspace_id: 'acme', automation_id: 'u1' })
  await call('delete_automation', { workspace_id: 'acme', automation_id: 'u1' })
  await call('approve_draft', { workspace_id: 'acme', draft_id: 'd1' })

  assert.deepEqual(requests, [
    { method: 'GET', path: base, body: undefined },
    { method: 'GET', path: `${base}/u1`, body: undefined },
    { method: 'POST', path: base, body: { automation: steps } },
    { method: 'PATCH', path: `${base}/u1`, body: { automation: { hold_for_approval: true, field_map: { title: 'headline' } } } },
    { method: 'POST', path: `${base}/u1/enable`, body: {} },
    { method: 'POST', path: `${base}/u1/disable`, body: {} },
    { method: 'POST', path: `${base}/u1/test`, body: {} },
    { method: 'GET', path: `${base}/u1/runs?per_page=10`, body: undefined },
    { method: 'POST', path: `${base}/u1/rotate_secret`, body: {} },
    { method: 'DELETE', path: `${base}/u1`, body: undefined },
    { method: 'POST', path: '/v1/workspaces/acme/drafts/d1/approve', body: {} },
  ])
})

test("refusals reach the caller as errors, in the API's words", async (t) => {
  const { call } = await connect(t)
  const text = (result: Awaited<ReturnType<typeof call>>) => (result.content as { text: string }[])[0].text

  const notReady = await call('enable_automation', { workspace_id: 'acme', automation_id: 'not-ready' })
  assert.ok(notReady.isError)
  assert.match(text(notReady), /Choose a Studio template/)

  const member = await call('disable_automation', { workspace_id: 'acme', automation_id: 'member' })
  assert.ok(member.isError)
})

test('reads are read-only, delete is destructive, and anything that lets posts go out is open-world', async (t) => {
  const { mcp } = await connect(t)
  const { tools } = await mcp.listTools()
  const hints = Object.fromEntries(tools.map((tool) => [tool.name, tool.annotations]))

  for (const name of ['list_automations', 'get_automation', 'list_automation_runs']) {
    assert.equal(hints[name]?.readOnlyHint, true, name)
  }
  assert.deepEqual(
    tools.filter((tool) => tool.annotations?.destructiveHint).map((tool) => tool.name).sort(),
    ['delete_automation', 'rotate_automation_secret'],
  )
  assert.deepEqual(
    tools.filter((tool) => tool.annotations?.openWorldHint).map((tool) => tool.name).sort(),
    ['approve_draft', 'enable_automation'],
  )
})
