import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'

// Posting windows (app spec 8, 12.3, 13.3): when posts may go out, the rules
// across all windows, and the open slots that follow from them. Roles, the
// module gate and the slot algorithm are the API's; these tools pass its
// answers on, warnings included.
const windows = (workspaceId: string) => `/workspaces/${workspaceId}/posting_windows`
const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] })

const workspace = z.string().describe('Workspace slug or UUID')
const minute = (what: string) =>
  z.number().int().min(0).max(1439).describe(`${what}, in minutes after midnight in the workspace time zone (540 is 9 AM)`)
const accounts = z.array(z.string()).optional().describe('UUIDs of the social accounts the post goes to')

const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const

const windowFields = {
  name: z.string().max(60).describe('Window name, for example Morning'),
  start_minute: minute('Start'),
  end_minute: minute('End, after the start (windows do not cross midnight)'),
  days: z.array(z.number().int().min(0).max(6)).describe('Days it applies: 0 is Monday, 6 is Sunday'),
  timing_mode: z.enum(['fixed_times', 'spread']).describe('Post at set times, or spread posts across the window'),
  fixed_times: z.array(z.number().int().min(0).max(1439)).describe('For fixed_times: minutes after midnight'),
  max_posts: z.number().int().min(1).max(20).describe('For spread: up to this many posts'),
  min_gap_minutes: z.number().int().min(0).max(720).describe('For spread: at least this many minutes apart'),
  platforms: z
    .array(z.enum(['linkedin', 'twitter', 'facebook', 'instagram', 'threads', 'bluesky', 'youtube']))
    .describe('Networks that can post in it (twitter is X)'),
  team_id: z.string().nullable().describe('UUID of the only team that may post in it; null for everyone'),
}

function query(params: Record<string, string | string[] | undefined>) {
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (Array.isArray(value)) for (const item of value) qs.append(`${key}[]`, item)
    else if (value !== undefined) qs.set(key, value)
  }
  return qs.size ? `?${qs}` : ''
}

export function registerPostingWindowTools(server: McpServer, client: OlliClient) {
  server.registerTool(
    'list_posting_windows',
    {
      description:
        "List the workspace's posting windows, each with a one-sentence reading, plus the rules across all windows in meta.settings (minimum gap, what it is counted on, and what happens outside a window) and the workspace time zone.",
      inputSchema: z.object({ workspace_id: workspace }).strict(),
      annotations: READ,
    },
    async ({ workspace_id }) => json(await client.get(windows(workspace_id))),
  )

  server.registerTool(
    'create_posting_window',
    {
      description:
        'Add a posting window (admins only). Overlaps with other windows and set times outside the hours are saved and returned in meta.warnings; an end time not after the start is refused.',
      inputSchema: z
        .object({
          workspace_id: workspace,
          ...windowFields,
          timing_mode: windowFields.timing_mode.optional(),
          fixed_times: windowFields.fixed_times.optional(),
          max_posts: windowFields.max_posts.optional(),
          min_gap_minutes: windowFields.min_gap_minutes.optional(),
          team_id: windowFields.team_id.optional(),
        })
        .strict(),
      annotations: WRITE,
    },
    async ({ workspace_id, ...fields }) => json(await client.post(windows(workspace_id), { posting_window: fields })),
  )

  server.registerTool(
    'update_posting_window',
    {
      description: 'Change a posting window (admins only). Give only what changes. Warnings come back in meta.warnings.',
      inputSchema: z
        .object({
          workspace_id: workspace,
          id: z.string().describe('Posting window UUID'),
          ...Object.fromEntries(Object.entries(windowFields).map(([key, schema]) => [key, schema.optional()])),
        })
        .strict(),
      annotations: WRITE,
    },
    async ({ workspace_id, id, ...fields }) =>
      json(await client.patch(`${windows(workspace_id)}/${id}`, { posting_window: fields })),
  )

  server.registerTool(
    'delete_posting_window',
    {
      description: 'Delete a posting window (admins only). Posts already scheduled keep their times.',
      inputSchema: z.object({ workspace_id: workspace, id: z.string().describe('Posting window UUID') }).strict(),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async ({ workspace_id, id }) => {
      await client.delete(`${windows(workspace_id)}/${id}`)
      return json({ deleted: true })
    },
  )

  server.registerTool(
    'update_posting_settings',
    {
      description:
        'Change the rules across all posting windows (admins only). Give only what changes: min_gap_minutes, min_gap_scope (account: the same account; workspace: any account) and outside_window_policy (warn: anyone can schedule outside a window, with a warning; admins_only: only admins can; block: nobody can).',
      inputSchema: z
        .object({
          workspace_id: workspace,
          min_gap_minutes: z.number().int().min(0).max(720).optional().describe('Minutes to keep between posts'),
          min_gap_scope: z.enum(['account', 'workspace']).optional().describe('What the gap is counted on'),
          outside_window_policy: z.enum(['warn', 'admins_only', 'block']).optional().describe('What happens outside a window'),
        })
        .strict(),
      annotations: WRITE,
    },
    async ({ workspace_id, ...fields }) =>
      json(await client.patch(`/workspaces/${workspace_id}/posting_settings`, { posting_settings: fields })),
  )

  server.registerTool(
    'list_posting_slots',
    {
      description:
        'List open posting slots between two dates (YYYY-MM-DD, at most 62 days apart), earliest first. Give social_account_ids for the slots those accounts can take. author_id defaults to the API key owner; only admins may pass someone else.',
      inputSchema: z
        .object({
          workspace_id: workspace,
          from: z.string().optional().describe('First day, YYYY-MM-DD (default: today in the workspace time zone)'),
          to: z.string().optional().describe('Last day, YYYY-MM-DD (default: six days after from)'),
          social_account_ids: accounts,
          author_id: z.string().optional().describe('UUID of the person the post is from'),
        })
        .strict(),
      annotations: READ,
    },
    async ({ workspace_id, ...params }) =>
      json(await client.get(`/workspaces/${workspace_id}/posting_slots${query(params)}`)),
  )

  server.registerTool(
    'get_next_posting_slot',
    {
      description: 'The first open posting slot from now, or null. Give social_account_ids for the accounts the post goes to.',
      inputSchema: z.object({ workspace_id: workspace, social_account_ids: accounts }).strict(),
      annotations: READ,
    },
    async ({ workspace_id, social_account_ids }) =>
      json(await client.get(`/workspaces/${workspace_id}/posting_slots/next${query({ social_account_ids })}`)),
  )
}
