import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'

// Goals, the weekly streak and next actions (app spec 9, 12.4, 13.3). They are
// personal: the API answers only for the API key's owner, so these tools never
// see anyone else's goals or streak (13.2 rule 5). Meeting a goal earns no points.
const me = (workspaceId: string) => `/workspaces/${workspaceId}/me`
const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] })

const workspace = z.string().describe('Workspace slug or UUID')
const goalId = z.string().describe("UUID of one of your goals, from list_my_goals")
const target = z.number().int().min(1).describe('How many posts, requests or impressions')
const period = z.enum(['week', 'month']).describe('week (Monday to Sunday in the workspace time zone) or month; impressions goals are monthly')

const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const

export function registerGoalTools(server: McpServer, client: OlliClient) {
  server.registerTool(
    'list_my_goals',
    {
      description:
        "List your own goals in a workspace with progress this period: the target as a sentence, progress, whether it is met, the days left, what counted and a hint. Nobody else can see them.",
      inputSchema: z.object({ workspace_id: workspace }).strict(),
      annotations: READ,
    },
    async ({ workspace_id }) => json(await client.get(`${me(workspace_id)}/goals`)),
  )

  server.registerTool(
    'create_my_goal',
    {
      description:
        'Add a personal goal. kind: publish_posts (your posts that publish), join_amplifications (amplification requests you join) or reach_impressions (impressions on your posts in a calendar month). At most 10 goals.',
      inputSchema: z
        .object({
          workspace_id: workspace,
          kind: z.enum(['publish_posts', 'join_amplifications', 'reach_impressions']).describe('What the goal counts'),
          target,
          period,
        })
        .strict(),
      annotations: WRITE,
    },
    async ({ workspace_id, ...goal }) => json(await client.post(`${me(workspace_id)}/goals`, { goal })),
  )

  server.registerTool(
    'update_my_goal',
    {
      description: 'Change the target or period of one of your goals. Give only what changes.',
      inputSchema: z.object({ workspace_id: workspace, goal_id: goalId, target: target.optional(), period: period.optional() }).strict(),
      annotations: WRITE,
    },
    async ({ workspace_id, goal_id, ...goal }) => json(await client.patch(`${me(workspace_id)}/goals/${goal_id}`, { goal })),
  )

  server.registerTool(
    'delete_my_goal',
    {
      description: 'Remove one of your goals. It stops showing; nothing else changes.',
      inputSchema: z.object({ workspace_id: workspace, goal_id: goalId }).strict(),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: false },
    },
    async ({ workspace_id, goal_id }) => {
      await client.delete(`${me(workspace_id)}/goals/${goal_id}`)
      return json({ deleted: true, goal_id })
    },
  )

  server.registerTool(
    'get_my_streak',
    {
      description:
        'Your weekly streak: weeks in a row with at least one of your posts published, the longest run, the last 12 weeks, and when this week ends.',
      inputSchema: z.object({ workspace_id: workspace }).strict(),
      annotations: READ,
    },
    async ({ workspace_id }) => json(await client.get(`${me(workspace_id)}/streak`)),
  )

  server.registerTool(
    'get_my_next_actions',
    {
      description:
        "Up to three things you should do next in a workspace, most pressing first: each with a title, the reason, the button's label, the app page it opens and any points it earns.",
      inputSchema: z.object({ workspace_id: workspace }).strict(),
      annotations: READ,
    },
    async ({ workspace_id }) => json(await client.get(`${me(workspace_id)}/next_actions`)),
  )
}
