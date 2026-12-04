import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'

export function registerSettingsTools(server: McpServer, client: OlliClient) {
  server.tool(
    'get_profile',
    'Get the current user profile (display name, email, job title, personal AI instructions, etc.)',
    {},
    async () => {
      const data = await client.get('/profile')
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.registerTool(
    'update_profile',
    {
      description:
        "Update the current user's own profile. Only the fields you send change; send an empty string to clear job_title or ai_instructions.",
      inputSchema: z
        .object({
          display_name: z.string().optional().describe('Display name (up to 100 characters)'),
          job_title: z.string().max(100).optional().describe('Job title, which the AI uses when writing (up to 100 characters)'),
          ai_instructions: z
            .string()
            .max(5000)
            .optional()
            .describe(
              'Personal AI instructions followed when generating content for this user, on top of the workspace settings (up to 5000 characters). Replaces the stored text.',
            ),
          photo_url: z.string().url().optional().describe('Profile image URL'),
        })
        .strict(),
    },
    async (params) => {
      const data = await client.patch('/profile', { user: params })
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'list_api_keys',
    'List API keys for the current user',
    {},
    async () => {
      const data = await client.get('/profile/api_keys')
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'create_api_key',
    'Generate a new API key. The full key value is only shown once in the response.',
    {
      name: z.string().describe('Descriptive name for the API key (e.g., "MCP Server", "CI/CD")'),
    },
    async ({ name }) => {
      const data = await client.post('/profile/api_keys', { api_key: { name } })
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'delete_api_key',
    'Revoke and delete an API key',
    {
      id: z.string().describe('API key UUID'),
    },
    async ({ id }) => {
      await client.delete(`/profile/api_keys/${id}`)
      return { content: [{ type: 'text', text: 'API key revoked and deleted.' }] }
    },
  )
}
