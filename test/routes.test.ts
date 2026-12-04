/**
 * Checks that every request an MCP tool can send matches a route in
 * olli-social-app. Tools are called through a real MCP client with fetch
 * stubbed out, so nothing leaves the process.
 *
 * Refresh test/fixtures/olli-app-routes.txt with scripts/export-rails-routes.rb.
 */

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { OlliClient } from '../src/client.js'

/** Prefix of every made-up ID, so a literal path segment never passes as an ID. */
const ID_PREFIX = 'p-'

/** A real file for tools that read one. */
const IMAGE_FILE = fileURLToPath(new URL('./fixtures/logo.png', import.meta.url))

interface JsonSchema {
  type?: string
  format?: string
  enum?: unknown[]
  minimum?: number
  items?: JsonSchema
  properties?: Record<string, JsonSchema>
  required?: string[]
}

const routes = readFileSync(new URL('./fixtures/olli-app-routes.txt', import.meta.url), 'utf-8')
  .split('\n')
  .filter((line) => line && !line.startsWith('#'))
  .map((line) => {
    const [method, path] = line.split(' ')
    return { method, segments: path.split('/') }
  })

function isRouted(method: string, pathname: string): boolean {
  const actual = pathname.split('/')
  return routes.some(
    (route) =>
      route.method === method &&
      route.segments.length === actual.length &&
      route.segments.every((segment, i) =>
        segment.startsWith(':') ? actual[i].startsWith(ID_PREFIX) : segment === actual[i],
      ),
  )
}

function sample(schema: JsonSchema, name: string): unknown {
  if (schema.enum) return schema.enum[0]
  if (name === 'file_path') return IMAGE_FILE
  switch (schema.type) {
    case 'integer':
    case 'number':
      return schema.minimum ?? 1
    case 'boolean':
      return true
    case 'array':
      return [sample(schema.items ?? {}, name)]
    case 'object':
      return sampleArgs(schema, schema.required ?? [])
  }
  if (schema.format === 'email') return 'p@example.com'
  if (schema.format === 'uri') return 'https://example.com/p'
  return `${ID_PREFIX}${name}`
}

function sampleArgs(schema: JsonSchema, names: string[]): Record<string, unknown> {
  return Object.fromEntries(names.map((n) => [n, sample(schema.properties?.[n] ?? {}, n)]))
}

/** Required arguments only, all arguments, and every value of every enum. */
function argumentSets(schema: JsonSchema): Record<string, unknown>[] {
  const all = sampleArgs(schema, Object.keys(schema.properties ?? {}))
  const perEnumValue = Object.entries(schema.properties ?? {}).flatMap(([name, property]) =>
    (property.enum ?? []).map((value) => ({ ...all, [name]: value })),
  )
  return [sampleArgs(schema, schema.required ?? []), all, ...perEnumValue]
}

test('the route matcher rejects unrouted methods and paths', () => {
  assert.ok(isRouted('GET', '/v1/workspaces/p-workspace_id/drafts/p-id'))
  assert.ok(!isRouted('GET', '/v1/workspaces/p-workspace_id/drafts/import'))
  assert.ok(!isRouted('PUT', '/v1/workspaces/p-workspace_id/campaigns'))
  assert.ok(!isRouted('GET', '/v1/workspaces/p-workspace_id/no_such_resource'))
})

test('every MCP tool request matches an olli-social-app route', async (t) => {
  const requests: { method: string; pathname: string }[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    requests.push({ method: init.method ?? 'GET', pathname: new URL(url).pathname })
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
  process.env.OLLI_API_KEY = 'test-key'
  process.env.OLLI_BASE_URL = 'http://olli.invalid/v1'

  // Load every file in src/tools, so a new tool file cannot skip the check.
  const server = new McpServer({ name: 'olli-route-check', version: '0' })
  const olli = new OlliClient()
  const toolsDir = new URL('../src/tools/', import.meta.url)
  for (const file of readdirSync(toolsDir).filter((f) => f.endsWith('.ts'))) {
    const module = (await import(new URL(file, toolsDir).href)) as Record<string, unknown>
    const register = Object.entries(module).filter(([name]) => name.startsWith('register'))
    assert.ok(register.length > 0, `${file} exports no register function`)
    for (const [, fn] of register) (fn as (s: McpServer, c: OlliClient) => void)(server, olli)
  }

  const mcp = new Client({ name: 'olli-route-check', version: '0' })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverSide), mcp.connect(clientSide)])
  t.after(() => mcp.close())

  const { tools } = await mcp.listTools()
  assert.ok(tools.length > 0, 'no tools registered')

  const unrouted = new Set<string>()
  for (const tool of tools) {
    for (const args of argumentSets(tool.inputSchema as JsonSchema)) {
      requests.length = 0
      const result = await mcp.callTool({ name: tool.name, arguments: args })
      assert.ok(!result.isError, `${tool.name} failed: ${JSON.stringify(result.content)}`)
      assert.ok(requests.length > 0, `${tool.name} sent no request`)
      for (const { method, pathname } of requests) {
        if (!isRouted(method, pathname)) unrouted.add(`${tool.name}: ${method} ${pathname}`)
      }
    }
  }

  assert.deepEqual([...unrouted].sort(), [])
  t.diagnostic(`${tools.length} tools checked against ${routes.length} routes`)
})
