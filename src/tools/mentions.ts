import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'

const base = (workspaceId: string) => `/workspaces/${workspaceId}/mentions`
const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] })

export function registerMentionTools(server: McpServer, client: OlliClient) {
  server.tool(
    'search_mentions',
    "Find people and companies to tag in a post: workspace members' accounts, the workspace's company pages, tracked profiles and people tagged before. An empty query lists recent ones. X is never searched. Pass the chosen suggestion's key to create_mention.",
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      q: z.string().optional().describe('Name or handle to look for'),
    },
    async ({ workspace_id, q }) => {
      const qs = q ? `?${new URLSearchParams({ q })}` : ''
      return json(await client.get(`${base(workspace_id)}/suggestions${qs}`))
    },
  )

  server.tool(
    'search_bluesky_mentions',
    'Search Bluesky for people to tag (queries of 2 or more characters). Pass the chosen suggestion\'s key to create_mention.',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      q: z.string().describe('Name or handle to look for'),
    },
    async ({ workspace_id, q }) => json(await client.get(`${base(workspace_id)}/bluesky?${new URLSearchParams({ q })}`)),
  )

  server.registerTool(
    'create_mention',
    {
      description:
        'Save a person or company to tag and get the token to put in post text, @[Name](mention:<id>). Pass key from search_mentions or search_bluesky_mentions, or key "linkedin" with profile (a LinkedIn company URL, an urn:li:person or urn:li:organization URN, or the /in/ URL of a tracked profile) and name. The result lists the networks the tag links on; elsewhere the plain name is sent. Build the token from the returned id and name: escape \\ and ] in the name with a backslash.',
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          key: z.string().describe('A suggestion key, or "linkedin"'),
          profile: z.string().optional().describe('With key "linkedin": a LinkedIn URL or URN'),
          name: z.string().optional().describe('With key "linkedin": the name as shown on LinkedIn'),
        })
        .strict(),
    },
    async ({ workspace_id, ...mention }) => json(await client.post(base(workspace_id), mention)),
  )

  server.tool(
    'get_mentions',
    'Look up saved mentions by id, for example the ids in @[Name](mention:<id>) tokens of a post, to see who they tag and on which networks.',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      ids: z.array(z.string()).min(1).max(100).describe("Mention UUIDs"),
    },
    async ({ workspace_id, ids }) =>
      json(await client.get(`${base(workspace_id)}?${new URLSearchParams({ ids: ids.join(',') })}`)),
  )
}
