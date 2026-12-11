/**
 * Checks what the Feed tools send and how they are annotated (app spec 13.2,
 * 13.3). Roles and duplicates are the API's. Fetch is stubbed, so nothing
 * leaves the process.
 */

import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { OlliClient } from '../src/client.js'
import { registerFeedTools } from '../src/tools/feed.js'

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
    return Response.json({})
  })
  process.env.OLLI_API_KEY = 'test-key'
  process.env.OLLI_BASE_URL = 'http://olli.invalid/v1'

  const server = new McpServer({ name: 'olli-feed-check', version: '0' })
  registerFeedTools(server, new OlliClient())
  const mcp = new Client({ name: 'olli-feed-check', version: '0' })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverSide), mcp.connect(clientSide)])
  t.after(() => mcp.close())
  return { mcp, requests, call: (name: string, args: Record<string, unknown>) => mcp.callTool({ name, arguments: args }) }
}

test('the Feed tools reach the endpoints of spec 12.1', async (t) => {
  const { call, requests } = await connect(t)
  await call('list_feed_items', { workspace_id: 'acme', source: 'rss', per_page: 10 })
  await call('list_feed_approvals', { workspace_id: 'acme' })
  await call('preview_link', { workspace_id: 'acme', url: 'https://news.example/a' })
  await call('clip_to_feed', { workspace_id: 'acme', url: 'https://news.example/a', quote: 'A line', note: 'For sales' })
  await call('get_feed_item', { workspace_id: 'acme', id: 'f1' })
  await call('approve_feed_item', { workspace_id: 'acme', id: 'f1' })
  await call('dismiss_feed_item', { workspace_id: 'acme', id: 'f1' })
  await call('restore_feed_item', { workspace_id: 'acme', id: 'f1' })
  await call('pin_feed_item', { workspace_id: 'acme', id: 'f1' })
  await call('unpin_feed_item', { workspace_id: 'acme', id: 'f1' })
  await call('get_feed_settings', { workspace_id: 'acme' })
  await call('update_feed_settings', { workspace_id: 'acme', hold_rss_items: false })

  assert.deepEqual(requests, [
    { method: 'GET', path: '/v1/workspaces/acme/feed_items?status=approved&source=rss&per_page=10', body: undefined },
    { method: 'GET', path: '/v1/workspaces/acme/feed_items?status=pending', body: undefined },
    { method: 'POST', path: '/v1/workspaces/acme/feed_items/preview', body: { url: 'https://news.example/a' } },
    {
      method: 'POST',
      path: '/v1/workspaces/acme/feed_items',
      body: { feed_item: { url: 'https://news.example/a', quote: 'A line', note: 'For sales' } },
    },
    { method: 'GET', path: '/v1/workspaces/acme/feed_items/f1', body: undefined },
    { method: 'POST', path: '/v1/workspaces/acme/feed_items/f1/approve', body: {} },
    { method: 'POST', path: '/v1/workspaces/acme/feed_items/f1/dismiss', body: {} },
    { method: 'POST', path: '/v1/workspaces/acme/feed_items/f1/restore', body: {} },
    { method: 'POST', path: '/v1/workspaces/acme/feed_items/f1/pin', body: {} },
    { method: 'DELETE', path: '/v1/workspaces/acme/feed_items/f1/pin', body: undefined },
    { method: 'GET', path: '/v1/workspaces/acme/feed_settings', body: undefined },
    { method: 'PATCH', path: '/v1/workspaces/acme/feed_settings', body: { feed_settings: { hold_rss_items: false } } },
  ])
})

test('clip_to_feed refuses a quote over 500 or a note over 140 characters, without sending', async (t) => {
  const { call, requests } = await connect(t)
  const long = await call('clip_to_feed', { workspace_id: 'acme', url: 'https://news.example/a', quote: 'a'.repeat(501) })
  const note = await call('clip_to_feed', { workspace_id: 'acme', url: 'https://news.example/a', note: 'a'.repeat(141) })

  assert.ok(long.isError && note.isError)
  assert.equal(requests.length, 0)
})

test('reads are read-only, dismiss is destructive, and only preview reaches the open web', async (t) => {
  const { mcp } = await connect(t)
  const { tools } = await mcp.listTools()
  const hints = Object.fromEntries(tools.map((tool) => [tool.name, tool.annotations]))

  for (const name of ['list_feed_items', 'list_feed_approvals', 'get_feed_settings', 'preview_link']) {
    assert.equal(hints[name]?.readOnlyHint, true, name)
  }
  for (const name of ['clip_to_feed', 'approve_feed_item', 'pin_feed_item', 'unpin_feed_item', 'update_feed_settings']) {
    assert.equal(hints[name]?.readOnlyHint, false, name)
    assert.equal(hints[name]?.destructiveHint, false, name)
  }
  assert.equal(hints.dismiss_feed_item?.destructiveHint, true)
  assert.deepEqual(tools.filter((tool) => tool.annotations?.openWorldHint).map((tool) => tool.name), ['preview_link'])
})
