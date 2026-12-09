import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'
import { SOCIAL_NETWORKS } from '../constants.js'

const base = (workspaceId: string) => `/workspaces/${workspaceId}`
const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] })

const BRANDED = 'Own domains need the Team or Custom plan; on other plans the API refuses with an upgrade message, which you should pass on.'

export function registerShortLinkTools(server: McpServer, client: OlliClient) {
  server.tool(
    'get_short_link_settings',
    "Read how links in posts are shortened: whether new posts shorten links, the domain short links use, whether own domains are on the plan, and the UTM parameters added to each link (each { value, override }; values may use fields such as {network} or {campaign}).",
    { workspace_id: z.string().describe('Workspace slug or UUID') },
    async ({ workspace_id }) => json(await client.get(`${base(workspace_id)}/short_link_settings`)),
  )

  server.registerTool(
    'update_short_link_settings',
    {
      description: `Change how links in posts are shortened. Workspace admins only. Send only what changes. ${BRANDED}`,
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          shorten_by_default: z.boolean().optional().describe('Whether new posts shorten their links'),
          domain_id: z
            .string()
            .optional()
            .describe("An active own domain's id (see list_short_link_domains), or an empty string for Olli's domain"),
          utm: z
            .record(
              z.string(),
              z.object({ value: z.string(), override: z.boolean().optional() }).strict(),
            )
            .optional()
            .describe('UTM parameters to change, by name (utm_source, utm_medium, utm_campaign, ...)'),
        })
        .strict(),
    },
    async ({ workspace_id, ...settings }) =>
      json(await client.patch(`${base(workspace_id)}/short_link_settings`, { short_link_settings: settings })),
  )

  server.tool(
    'list_short_link_domains',
    'List the workspace\'s own short link domains and their status (pending until DNS and the certificate are ready, then active). Workspace admins only.',
    { workspace_id: z.string().describe('Workspace slug or UUID') },
    async ({ workspace_id }) => json(await client.get(`${base(workspace_id)}/short_link_domains`)),
  )

  server.tool(
    'add_short_link_domain',
    `Add an own domain for short links, such as go.example.com. The result gives the DNS record to create; then call check_short_link_domain. Workspace admins only. ${BRANDED}`,
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      hostname: z.string().describe('A subdomain the workspace controls, e.g. go.example.com'),
    },
    async ({ workspace_id, hostname }) =>
      json(await client.post(`${base(workspace_id)}/short_link_domains`, { hostname })),
  )

  server.tool(
    'check_short_link_domain',
    'Check whether an own domain\'s DNS and certificate are ready, and make it active when they are. Workspace admins only.',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Short link domain UUID'),
    },
    async ({ workspace_id, id }) =>
      json(await client.post(`${base(workspace_id)}/short_link_domains/${id}/check`, {})),
  )

  server.tool(
    'delete_short_link_domain',
    "Remove an own short link domain. New posts stop using it at once. If posts already link through it, it is retired and keeps serving those links; otherwise it is deleted. Workspace admins only.",
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Short link domain UUID'),
    },
    async ({ workspace_id, id }) => {
      await client.delete(`${base(workspace_id)}/short_link_domains/${id}`)
      return { content: [{ type: 'text', text: 'Short link domain removed.' }] }
    },
  )

  server.tool(
    'list_short_links',
    'Clicks on the short links in posts: total clicks by people, bot clicks counted apart, clicks by network and by device, and each link with its post. Answers which posts drove traffic.',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      since: z.string().optional().describe('Count clicks from this date (YYYY-MM-DD or ISO 8601)'),
      calendar_event_id: z.string().optional().describe('Only the links in this post'),
      network: z.enum(SOCIAL_NETWORKS).optional().describe('Only links posted to this network'),
      limit: z.number().int().min(1).max(200).optional().describe('Max links, newest first (default: 50)'),
    },
    async ({ workspace_id, limit, ...filters }) => {
      const params = new URLSearchParams(
        Object.entries(filters).filter(([, v]) => v !== undefined) as [string, string][],
      )
      if (limit !== undefined) params.set('limit', String(limit))
      const qs = params.size ? `?${params}` : ''
      return json(await client.get(`${base(workspace_id)}/short_links${qs}`))
    },
  )
}
