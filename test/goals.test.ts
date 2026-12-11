/**
 * Checks what the goal, streak and next-action tools send and how they are
 * annotated (app spec 12.4, 13.2 rule 5, 13.3). The API answers only for the
 * key's owner. Fetch is stubbed, so nothing leaves the process.
 */

import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { OlliClient } from '../src/client.js'
import { registerGoalTools } from '../src/tools/goals.js'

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
    if (parsed.pathname.endsWith('/goals/someone-elses')) {
      return Response.json({ error: { code: 'NOT_FOUND', message: 'Not found' } }, { status: 404 })
    }
    return Response.json({})
  })
  process.env.OLLI_API_KEY = 'test-key'
  process.env.OLLI_BASE_URL = 'http://olli.invalid/v1'

  const server = new McpServer({ name: 'olli-goal-check', version: '0' })
  registerGoalTools(server, new OlliClient())
  const mcp = new Client({ name: 'olli-goal-check', version: '0' })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverSide), mcp.connect(clientSide)])
  t.after(() => mcp.close())
  return { mcp, requests, call: (name: string, args: Record<string, unknown>) => mcp.callTool({ name, arguments: args }) }
}

test('the goal tools reach the endpoints of spec 12.4', async (t) => {
  const { call, requests } = await connect(t)
  const base = '/v1/workspaces/acme/me'
  await call('list_my_goals', { workspace_id: 'acme' })
  await call('create_my_goal', { workspace_id: 'acme', kind: 'publish_posts', target: 2, period: 'week' })
  await call('update_my_goal', { workspace_id: 'acme', goal_id: 'g1', target: 3 })
  await call('delete_my_goal', { workspace_id: 'acme', goal_id: 'g1' })
  await call('get_my_streak', { workspace_id: 'acme' })
  await call('get_my_next_actions', { workspace_id: 'acme' })

  assert.deepEqual(requests, [
    { method: 'GET', path: `${base}/goals`, body: undefined },
    { method: 'POST', path: `${base}/goals`, body: { goal: { kind: 'publish_posts', target: 2, period: 'week' } } },
    { method: 'PATCH', path: `${base}/goals/g1`, body: { goal: { target: 3 } } },
    { method: 'DELETE', path: `${base}/goals/g1`, body: undefined },
    { method: 'GET', path: `${base}/streak`, body: undefined },
    { method: 'GET', path: `${base}/next_actions`, body: undefined },
  ])
})

test("another person's goal is an error, as the API says", async (t) => {
  const { call } = await connect(t)
  const result = await call('update_my_goal', { workspace_id: 'acme', goal_id: 'someone-elses', target: 9 })
  assert.ok(result.isError)
})

test('reads are read-only, only delete is destructive, and nothing is open-world', async (t) => {
  const { mcp } = await connect(t)
  const { tools } = await mcp.listTools()
  const hints = Object.fromEntries(tools.map((tool) => [tool.name, tool.annotations]))
  for (const name of ['list_my_goals', 'get_my_streak', 'get_my_next_actions']) {
    assert.equal(hints[name]?.readOnlyHint, true, name)
  }
  assert.deepEqual(tools.filter((tool) => tool.annotations?.destructiveHint).map((tool) => tool.name), ['delete_my_goal'])
  assert.deepEqual(tools.filter((tool) => tool.annotations?.openWorldHint), [])
})
