#!/usr/bin/env node
import { startAnalytics } from './analytics.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { OlliClient } from './client.js'
import { buildServer } from './server.js'

// stdout carries the MCP protocol and nothing else. The transport writes to
// process.stdout directly, so send every library's console logging to stderr.
console.log = console.info = console.debug = console.error

const client = new OlliClient()
const server = buildServer(client)

// Must run after every tool is registered and before connect.
await startAnalytics(server, client)

const transport = new StdioServerTransport()
server.connect(transport).catch((err) => {
  console.error('Fatal MCP error:', err)
  process.exit(1)
})
