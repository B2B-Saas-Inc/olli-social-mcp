#!/usr/bin/env node
// Starts the hosted Olli MCP server (see hosted.ts).
import { configFromEnv, createHostedServer } from './hosted.js'

const port = Number(process.env.PORT ?? 8080)
const config = configFromEnv()
createHostedServer(config).listen(port, () => {
  console.error(`Olli MCP server listening on :${port}, serving ${config.publicUrl}/mcp`)
})
