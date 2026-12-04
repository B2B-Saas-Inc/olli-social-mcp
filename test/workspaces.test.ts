/**
 * Checks that update_workspace offers only what PATCH /v1/workspaces/:id
 * permits (workspace_update_params in olli-social-app). The API drops anything
 * else and still answers 200. Fetch is stubbed, so nothing leaves the process.
 */

import assert from 'node:assert/strict'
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

/** workspace_update_params, less logo_attachment: a file this server cannot upload. */
const PERMITTED = ['company_size', 'description', 'domain', 'industry', 'name', 'settings']
const PERMITTED_SETTINGS = ['ai_instructions', 'brand_block_list', 'brand_voice', 'common_misspellings']
const PERMITTED_MISSPELLING = ['correct', 'wrong']

async function connect(t: TestContext) {
  const requests: { method: string; pathname: string; body: unknown }[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push({
      method: init.method ?? 'GET',
      pathname: new URL(url).pathname,
      body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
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
  return { mcp, requests }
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
