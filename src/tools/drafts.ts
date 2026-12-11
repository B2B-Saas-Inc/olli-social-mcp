import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'
import { MENTION_RULE, PLATFORMS, X_RULE } from '../constants.js'

const ACCOUNT_HELP =
  'Name the account with social_account_id (from list_social_accounts), on any network. integration_id with author_type is the older LinkedIn-only form.'

const accountArgs = {
  social_account_id: z.string().optional().describe('Social account UUID from list_social_accounts'),
  integration_id: z.string().optional().describe('Older form: LinkedIn integration UUID'),
  author_type: z
    .enum(['member', 'organization'])
    .optional()
    .describe('With integration_id: post as the member or the company page'),
  media_asset_id: z.string().optional().describe("Attach this Library asset instead of the draft's file"),
}

const base = (workspaceId: string) => `/workspaces/${workspaceId}/drafts`

export function registerDraftTools(server: McpServer, client: OlliClient) {
  server.tool(
    'list_drafts',
    'List drafts in a workspace. Supports pagination.',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      platform: z.enum(PLATFORMS).optional(),
      q: z.string().optional().describe('Search query'),
      page: z.number().optional().describe('Page number (default: 1)'),
      per_page: z.number().optional().describe('Results per page (default: 25, max: 100)'),
    },
    async ({ workspace_id, page, per_page, ...filters }) => {
      const params = new URLSearchParams(
        Object.entries(filters).filter(([, v]) => v !== undefined) as [string, string][],
      )
      if (page !== undefined) params.set('page', String(page))
      if (per_page !== undefined) params.set('per_page', String(Math.min(per_page, 100)))
      const qs = params.size ? `?${params}` : ''
      const data = await client.get(`${base(workspace_id)}${qs}`)
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'get_draft',
    'Get a single draft',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Draft UUID'),
    },
    async ({ workspace_id, id }) => {
      const data = await client.get(`${base(workspace_id)}/${id}`)
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'create_draft',
    `Create a new draft. ${MENTION_RULE}`,
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      title: z.string().optional(),
      content: z.string().describe('Post content'),
      platform: z.enum(PLATFORMS).optional(),
      campaign_id: z.string().optional().describe('Campaign UUID'),
      status: z.enum(['draft', 'ready', 'scheduled', 'published']).optional(),
      notes: z.string().optional(),
      media_url: z.string().url().optional(),
    },
    async ({ workspace_id, ...params }) => {
      const data = await client.post(base(workspace_id), { draft: params })
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'update_draft',
    'Update a draft',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Draft UUID'),
      title: z.string().optional(),
      content: z.string().optional(),
      platform: z.enum(PLATFORMS).optional(),
      campaign_id: z.string().optional(),
      status: z.enum(['draft', 'ready', 'scheduled', 'published']).optional(),
      notes: z.string().optional(),
      media_url: z.string().url().optional(),
    },
    async ({ workspace_id, id, ...params }) => {
      const data = await client.patch(`${base(workspace_id)}/${id}`, { draft: params })
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'delete_draft',
    'Delete a draft',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Draft UUID'),
    },
    async ({ workspace_id, id }) => {
      await client.delete(`${base(workspace_id)}/${id}`)
      return { content: [{ type: 'text', text: 'Draft deleted.' }] }
    },
  )

  server.tool(
    'publish_draft',
    `Publish a draft now to one social account, using the draft's version for that account's network. ${ACCOUNT_HELP} ${X_RULE}`,
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Draft UUID'),
      ...accountArgs,
    },
    async ({ workspace_id, id, ...account }) => {
      const data = await client.post(`${base(workspace_id)}/${id}/publish_now`, account)
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'schedule_draft',
    `Schedule a draft to publish later to one social account, using the draft's version for that account's network. Give scheduled_for, or at: "next_open_slot" for the first open posting slot. A time outside the workspace's posting windows is refused, or scheduled with an outside_posting_window warning in meta.warnings: tell the user. ${ACCOUNT_HELP} ${X_RULE}`,
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Draft UUID'),
      scheduled_for: z.string().optional().describe('ISO 8601 datetime to publish at'),
      at: z.enum(['next_open_slot']).optional().describe('next_open_slot: the first open posting slot, instead of scheduled_for'),
      ...accountArgs,
    },
    async ({ workspace_id, id, ...rest }) => {
      const data = await client.post(`${base(workspace_id)}/${id}/schedule`, rest)
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )
}
