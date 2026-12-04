/**
 * Pins the cap on tool argument size. zod builds one issue for every invalid
 * element, so without a cap one oversized call can stall the server
 * (GHSA-mrhx-c7xc-m3w5). This starts the real entry point over stdio, with
 * analytics off and the API replaced by a local server, so nothing leaves the
 * machine.
 */

import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const MAX_ELEMENTS = 10_000

test('a tool call over the argument cap is rejected before validation', async (t) => {
  let apiRequests = 0
  const api = createServer((request, response) => {
    apiRequests += 1
    request.resume().on('end', () => response.setHeader('Content-Type', 'application/json').end('{}'))
  })
  await new Promise<void>((resolve) => api.listen(0, '127.0.0.1', resolve))
  t.after(() => api.close())

  const mcp = new Client({ name: 'olli-limit-check', version: '0' })
  await mcp.connect(
    new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/index.ts'],
      env: {
        OLLI_API_KEY: 'test-key',
        OLLI_BASE_URL: `http://127.0.0.1:${(api.address() as AddressInfo).port}/v1`,
        OLLI_MCP_ANALYTICS: 'false',
      },
    }),
  )
  t.after(() => mcp.close())

  // workspace_id, title and tags count as three elements; each tag counts as one.
  const createCampaign = (tags: unknown[]) =>
    mcp.callTool({ name: 'create_campaign', arguments: { workspace_id: 'w', title: 't', tags } })
  const text = (result: Awaited<ReturnType<typeof createCampaign>>) =>
    (result.content as { text: string }[])[0].text

  const atCap = await createCampaign(Array(MAX_ELEMENTS - 3).fill('a'))
  assert.notEqual(atCap.isError, true, text(atCap).slice(0, 200))
  assert.equal(apiRequests, 1)

  // Invalid tags: the answer names the cap, so zod never saw them.
  const overCap = await createCampaign(Array(MAX_ELEMENTS - 2).fill(1))
  assert.equal(overCap.isError, true)
  assert.match(text(overCap), /more than the maximum of 10000 elements/)
  assert.equal(apiRequests, 1)

  const afterwards = await createCampaign(['a'])
  assert.notEqual(afterwards.isError, true)
  assert.equal(apiRequests, 2)
})
