import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'

// The Feed (app spec 6, 12.1, 13.3): what the team is cleared to share, the
// queue waiting for approval, and clipping. Roles, duplicates and the module
// gate are the API's; these tools pass its answers on.
const items = (workspaceId: string) => `/workspaces/${workspaceId}/feed_items`
const settings = (workspaceId: string) => `/workspaces/${workspaceId}/feed_settings`
const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] })

const workspace = z.string().describe('Workspace slug or UUID')
const itemId = z.string().describe('Feed item UUID')
const page = z.number().int().min(1).optional().describe('Page number (default: 1)')
const perPage = z.number().int().min(1).max(100).optional().describe('Results per page (default: 25, max: 100)')

const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const

function query(params: Record<string, string | number | undefined>) {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== undefined) qs.set(key, String(value))
  return qs.size ? `?${qs}` : ''
}

export function registerFeedTools(server: McpServer, client: OlliClient) {
  server.registerTool(
    'list_feed_items',
    {
      description:
        "List the workspace's Feed: links and posts the team is cleared to share, pinned first, then newest. Filter by source: team (company and member posts), rss or clip. meta.counts holds the totals.",
      inputSchema: z
        .object({
          workspace_id: workspace,
          source: z.enum(['team', 'rss', 'clip']).optional().describe('Only this source'),
          page,
          per_page: perPage,
        })
        .strict(),
      annotations: READ,
    },
    async ({ workspace_id, source, page, per_page }) =>
      json(await client.get(`${items(workspace_id)}${query({ status: 'approved', source, page, per_page })}`)),
  )

  server.registerTool(
    'list_feed_approvals',
    {
      description:
        'List items waiting for approval before they join the Feed. Admins see every waiting item; members see only the links they clipped themselves.',
      inputSchema: z.object({ workspace_id: workspace, page, per_page: perPage }).strict(),
      annotations: READ,
    },
    async ({ workspace_id, page, per_page }) =>
      json(await client.get(`${items(workspace_id)}${query({ status: 'pending', page, per_page })}`)),
  )

  server.registerTool(
    'preview_link',
    {
      description:
        "Read a web page's title, site, description and picture without saving anything, and say whether the link is already in the Feed (existing_item_id). Limited to 30 a minute per person.",
      inputSchema: z.object({ workspace_id: workspace, url: z.string().url().describe('The web address, http or https') }).strict(),
      annotations: { ...READ, openWorldHint: true },
    },
    async ({ workspace_id, url }) => json(await client.post(`${items(workspace_id)}/preview`, { url })),
  )

  server.registerTool(
    'clip_to_feed',
    {
      description:
        "Clip a link to the Feed. An admin's clip is approved at once; anyone else's waits for an admin. A link already approved is refused with error code DUPLICATE and details.existing_id. A second clip of a waiting link adds its quote and note to that item.",
      inputSchema: z
        .object({
          workspace_id: workspace,
          url: z.string().url().describe('The web address, http or https'),
          quote: z.string().max(500).optional().describe('A line from the page, up to 500 characters'),
          note: z.string().max(140).optional().describe('A note for the team, up to 140 characters'),
        })
        .strict(),
      annotations: WRITE,
    },
    async ({ workspace_id, ...feed_item }) => json(await client.post(items(workspace_id), { feed_item })),
  )

  server.registerTool(
    'get_feed_item',
    {
      description:
        "Read one Feed item: its link or post, quote, note, who clipped it and its status. Members can read approved items and their own clips.",
      inputSchema: z.object({ workspace_id: workspace, id: itemId }).strict(),
      annotations: READ,
    },
    async ({ workspace_id, id }) => json(await client.get(`${items(workspace_id)}/${id}`)),
  )

  server.registerTool(
    'approve_feed_item',
    {
      description: 'Approve a waiting Feed item so the whole team can share it (admins only). Tells the person who clipped it.',
      inputSchema: z.object({ workspace_id: workspace, id: itemId }).strict(),
      annotations: WRITE,
    },
    async ({ workspace_id, id }) => json(await client.post(`${items(workspace_id)}/${id}/approve`, {})),
  )

  server.registerTool(
    'dismiss_feed_item',
    {
      description:
        'Dismiss a Feed item (admins, or the person who clipped it while it waits). It can be restored in the app for 30 days, then it is deleted.',
      inputSchema: z.object({ workspace_id: workspace, id: itemId }).strict(),
      annotations: { ...WRITE, destructiveHint: true },
    },
    async ({ workspace_id, id }) => json(await client.post(`${items(workspace_id)}/${id}/dismiss`, {})),
  )

  server.registerTool(
    'restore_feed_item',
    {
      description:
        'Bring back a dismissed Feed item within 30 days of dismissal, as approved (admins only). Refused if the same link is already back in the Feed.',
      inputSchema: z.object({ workspace_id: workspace, id: itemId }).strict(),
      annotations: WRITE,
    },
    async ({ workspace_id, id }) => json(await client.post(`${items(workspace_id)}/${id}/restore`, {})),
  )

  server.registerTool(
    'pin_feed_item',
    {
      description: 'Pin an approved Feed item to the top of the Feed (admins only).',
      inputSchema: z.object({ workspace_id: workspace, id: itemId }).strict(),
      annotations: { ...WRITE, idempotentHint: true },
    },
    async ({ workspace_id, id }) => json(await client.post(`${items(workspace_id)}/${id}/pin`, {})),
  )

  server.registerTool(
    'unpin_feed_item',
    {
      description: 'Unpin a Feed item (admins only).',
      inputSchema: z.object({ workspace_id: workspace, id: itemId }).strict(),
      annotations: { ...WRITE, idempotentHint: true },
    },
    async ({ workspace_id, id }) => json(await client.delete(`${items(workspace_id)}/${id}/pin`)),
  )

  server.registerTool(
    'get_feed_settings',
    {
      description:
        "Read the Feed's approval settings: approve_company_posts (company page posts join at once), hold_member_posts (members' own posts wait for an admin) and hold_rss_items (RSS items wait for an admin).",
      inputSchema: z.object({ workspace_id: workspace }).strict(),
      annotations: READ,
    },
    async ({ workspace_id }) => json(await client.get(settings(workspace_id))),
  )

  server.registerTool(
    'update_feed_settings',
    {
      description: "Change the Feed's approval settings (admins only). Only the keys sent change.",
      inputSchema: z
        .object({
          workspace_id: workspace,
          approve_company_posts: z.boolean().optional().describe('Company page posts join the Feed at once'),
          hold_member_posts: z.boolean().optional().describe("Members' own posts wait for an admin"),
          hold_rss_items: z.boolean().optional().describe('RSS items wait for an admin'),
        })
        .strict(),
      annotations: { ...WRITE, idempotentHint: true },
    },
    async ({ workspace_id, ...feed_settings }) => json(await client.patch(settings(workspace_id), { feed_settings })),
  )
}
