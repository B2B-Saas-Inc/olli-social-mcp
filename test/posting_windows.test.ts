/**
 * Checks what the posting-window tools send and how they are annotated (app
 * spec 12.3, 13.3), and that schedule_draft can ask for the next open slot.
 * The slot algorithm and the outside-window policy are the API's. Fetch is
 * stubbed, so nothing leaves the process.
 */

import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { OlliClient } from '../src/client.js'
import { registerPostingWindowTools } from '../src/tools/posting_windows.js'
import { registerDraftTools } from '../src/tools/drafts.js'

interface Sent {
  method: string
  path: string
  body: unknown
}

const WARNING = {
  code: 'outside_posting_window',
  message: 'This time is outside your posting windows. It will still be scheduled.',
  window_ids: ['w1'],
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
    if (parsed.pathname.endsWith('/d-blocked/schedule')) {
      const message = 'This time is outside your posting windows, and posts cannot be scheduled outside them.'
      return Response.json({ error: { code: 'OUTSIDE_POSTING_WINDOW', message } }, { status: 422 })
    }
    if (parsed.pathname.endsWith('/d-admins/schedule')) {
      const message = 'This time is outside your posting windows. Only an admin can schedule a post outside them.'
      return Response.json({ error: { code: 'OUTSIDE_POSTING_WINDOW', message } }, { status: 403 })
    }
    if (parsed.pathname.endsWith('/schedule')) {
      return Response.json({ data: { calendar_event_id: 'e1' }, meta: { warnings: [WARNING] } }, { status: 201 })
    }
    return Response.json({})
  })
  process.env.OLLI_API_KEY = 'test-key'
  process.env.OLLI_BASE_URL = 'http://olli.invalid/v1'

  const server = new McpServer({ name: 'olli-posting-check', version: '0' })
  const olli = new OlliClient()
  registerPostingWindowTools(server, olli)
  registerDraftTools(server, olli)
  const mcp = new Client({ name: 'olli-posting-check', version: '0' })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverSide), mcp.connect(clientSide)])
  t.after(() => mcp.close())
  return { mcp, requests, call: (name: string, args: Record<string, unknown>) => mcp.callTool({ name, arguments: args }) }
}

test('the posting-window tools reach the endpoints of spec 12.3', async (t) => {
  const { call, requests } = await connect(t)
  const morning = { name: 'Morning', start_minute: 540, end_minute: 720, days: [0, 1, 2, 3, 4], platforms: ['linkedin'] }
  await call('list_posting_windows', { workspace_id: 'acme' })
  await call('create_posting_window', { workspace_id: 'acme', ...morning, fixed_times: [570, 660] })
  await call('update_posting_window', { workspace_id: 'acme', id: 'w1', end_minute: 780 })
  await call('delete_posting_window', { workspace_id: 'acme', id: 'w1' })
  await call('update_posting_settings', { workspace_id: 'acme', outside_window_policy: 'admins_only' })
  await call('list_posting_slots', { workspace_id: 'acme', from: '2027-01-04', to: '2027-01-08', social_account_ids: ['a1', 'a2'] })
  await call('get_next_posting_slot', { workspace_id: 'acme', social_account_ids: ['a1'] })

  assert.deepEqual(requests, [
    { method: 'GET', path: '/v1/workspaces/acme/posting_windows', body: undefined },
    {
      method: 'POST',
      path: '/v1/workspaces/acme/posting_windows',
      body: { posting_window: { ...morning, fixed_times: [570, 660] } },
    },
    { method: 'PATCH', path: '/v1/workspaces/acme/posting_windows/w1', body: { posting_window: { end_minute: 780 } } },
    { method: 'DELETE', path: '/v1/workspaces/acme/posting_windows/w1', body: undefined },
    {
      method: 'PATCH',
      path: '/v1/workspaces/acme/posting_settings',
      body: { posting_settings: { outside_window_policy: 'admins_only' } },
    },
    {
      method: 'GET',
      path: '/v1/workspaces/acme/posting_slots?from=2027-01-04&to=2027-01-08&social_account_ids%5B%5D=a1&social_account_ids%5B%5D=a2',
      body: undefined,
    },
    { method: 'GET', path: '/v1/workspaces/acme/posting_slots/next?social_account_ids%5B%5D=a1', body: undefined },
  ])
})

test('schedule_draft asks for the next open slot and passes the outside-window warning on', async (t) => {
  const { call, requests } = await connect(t)
  const result = await call('schedule_draft', { workspace_id: 'acme', id: 'd1', at: 'next_open_slot', social_account_id: 'a1' })

  assert.deepEqual(requests, [
    { method: 'POST', path: '/v1/workspaces/acme/drafts/d1/schedule', body: { at: 'next_open_slot', social_account_id: 'a1' } },
  ])
  const text = (result.content as { text: string }[])[0].text
  assert.match(text, /outside_posting_window/)
})

test('a refusal under block or admins_only reaches the caller as an error, in the API\'s words', async (t) => {
  const { call } = await connect(t)
  const at = '2027-01-09T15:00:00Z'
  const blocked = await call('schedule_draft', { workspace_id: 'acme', id: 'd-blocked', scheduled_for: at, social_account_id: 'a1' })
  const admins = await call('schedule_draft', { workspace_id: 'acme', id: 'd-admins', scheduled_for: at, social_account_id: 'a1' })
  const text = (result: typeof blocked) => (result.content as { text: string }[])[0].text

  assert.ok(blocked.isError && admins.isError)
  assert.match(text(blocked), /posts cannot be scheduled outside them/)
  assert.match(text(admins), /Only an admin can schedule a post outside them/)
})

test('reads are read-only and only delete is destructive', async (t) => {
  const { mcp } = await connect(t)
  const { tools } = await mcp.listTools()
  const hints = Object.fromEntries(tools.map((tool) => [tool.name, tool.annotations]))

  for (const name of ['list_posting_windows', 'list_posting_slots', 'get_next_posting_slot']) {
    assert.equal(hints[name]?.readOnlyHint, true, name)
  }
  for (const name of ['create_posting_window', 'update_posting_window', 'update_posting_settings']) {
    assert.equal(hints[name]?.readOnlyHint, false, name)
    assert.equal(hints[name]?.destructiveHint, false, name)
  }
  assert.equal(hints.delete_posting_window?.destructiveHint, true)
})
