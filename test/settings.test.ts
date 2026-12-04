/**
 * Checks update_profile against what PATCH /v1/profile permits (user_params in
 * olli-social-app's users_controller.rb). The API drops anything else and still
 * answers 200. Fetch is stubbed, so nothing leaves the process.
 */

import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { OlliClient } from '../src/client.js'
import { registerSettingsTools } from '../src/tools/settings.js'

const PERMITTED = ['ai_instructions', 'display_name', 'job_title', 'photo_url']

async function connect(t: TestContext) {
  const requests: { method: string; pathname: string; body: unknown }[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push({
      method: init.method ?? 'GET',
      pathname: new URL(url).pathname,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body,
    })
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
  process.env.OLLI_API_KEY = 'test-key'
  process.env.OLLI_BASE_URL = 'http://olli.invalid/v1'

  const server = new McpServer({ name: 'olli-settings-check', version: '0' })
  registerSettingsTools(server, new OlliClient())
  const mcp = new Client({ name: 'olli-settings-check', version: '0' })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverSide), mcp.connect(clientSide)])
  t.after(() => mcp.close())
  return { mcp, requests }
}

test('update_profile offers exactly the parameters the API permits', async (t) => {
  const { mcp } = await connect(t)
  const { tools } = await mcp.listTools()
  const schema = tools.find((tool) => tool.name === 'update_profile')?.inputSchema

  assert.deepEqual(Object.keys(schema?.properties ?? {}).sort(), PERMITTED)
})

// An empty value clears the field, so the tool must not strip it.
test('update_profile sends only the parameters given, under user', async (t) => {
  const { mcp, requests } = await connect(t)
  const updates = [
    {
      display_name: 'Sam Example',
      job_title: 'Head of Marketing',
      ai_instructions: 'Write in plain English.',
      photo_url: 'https://example.com/sam.png',
    },
    { ai_instructions: '' },
    { job_title: '' },
    { job_title: 'a'.repeat(100), ai_instructions: 'a'.repeat(5000) },
  ]

  for (const args of updates) {
    const result = await mcp.callTool({ name: 'update_profile', arguments: args })
    assert.ok(!result.isError, JSON.stringify(result.content))
  }

  assert.deepEqual(
    requests,
    updates.map((user) => ({ method: 'PATCH', pathname: '/v1/profile', body: { user } })),
  )
})

test('update_profile rejects input the API would drop or refuse, without sending a request', async (t) => {
  const { mcp, requests } = await connect(t)
  const refused = {
    bio: { bio: 'About me' },
    timezone: { timezone: 'America/New_York' },
    avatar_url: { avatar_url: 'https://example.com/sam.png' },
    'a long job_title': { job_title: 'a'.repeat(101) },
    'long ai_instructions': { ai_instructions: 'a'.repeat(5001) },
  }

  for (const [label, args] of Object.entries(refused)) {
    // A permitted field alongside it must not let the call through.
    const result = await mcp.callTool({ name: 'update_profile', arguments: { display_name: 'Sam Example', ...args } })
    assert.ok(result.isError, `${label} was accepted`)
  }

  assert.deepEqual(requests, [])
})
