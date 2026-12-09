import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'
import { SOCIAL_NETWORKS } from '../constants.js'

const PERIODS = [
  'current_month',
  'last_month',
  'last_7_days',
  'last_30_days',
  'last_90_days',
  'all_time',
] as const

export function registerAnalyticsTools(server: McpServer, client: OlliClient) {
  server.tool(
    'get_analytics',
    'Get workspace analytics (impressions, engagement, follower growth)',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      period: z.enum(PERIODS).default('last_30_days').describe('Time period for analytics'),
    },
    async ({ workspace_id, period }) => {
      const data = await client.get(
        `/workspaces/${workspace_id}/analytics?period=${period}`,
      )
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'list_post_metrics',
    'Numbers for published posts on every network (LinkedIn, X, Facebook, Instagram, Threads, Bluesky, YouTube): totals per network, impressions or views, likes, comments, shares and clicks per post, and coverage, which says which networks report which numbers. Networks that report views instead of impressions are marked.',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      period: z.enum(PERIODS).default('last_30_days').describe('Time period'),
      platform: z.enum(SOCIAL_NETWORKS).optional().describe('Only this network'),
    },
    async ({ workspace_id, period, platform }) => {
      const params = new URLSearchParams({ period })
      if (platform) params.set('platform', platform)
      const data = await client.get(`/workspaces/${workspace_id}/analytics/posts?${params}`)
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'sync_x_post_metrics',
    "Ask X for fresh numbers on the workspace's recent X posts. X numbers are otherwise refreshed on a schedule, and this can run only now and then: if it ran recently the API says when to try again. Posting to X and its numbers need the Team or Custom plan; on other plans the API refuses with an upgrade message, which you should pass on.",
    { workspace_id: z.string().describe('Workspace slug or UUID') },
    async ({ workspace_id }) => {
      const data = await client.post(`/workspaces/${workspace_id}/analytics/sync_x`, {})
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )
}
