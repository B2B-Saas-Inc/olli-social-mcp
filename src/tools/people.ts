import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'

const ROLES = ['admin', 'member', 'influencer', 'vip'] as const

/** The most people one call may invite. Each invitation sends an email and holds a seat. */
const MAX_INVITEES = 50

export function registerPeopleTools(server: McpServer, client: OlliClient) {
  server.registerTool(
    'invite_members',
    {
      description:
        `Invite up to ${MAX_INVITEES} people to a workspace in one call, each with a role and the teams they join when they accept. Use it to bring in coworkers found in another tool (a company directory, Slack, a spreadsheet) already sorted into teams: create the teams first with create_team, then pass each person's team_ids. Each person gets an invitation email from Olli, and a pending invitation holds a seat on the workspace's plan, so show the user the list and get their go-ahead before calling. People are invited one at a time: the result says who was invited and who was not and why, and a failure does not stop the rest. Requires workspace admin.`,
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          people: z
            .array(
              z
                .object({
                  email: z.string().email().describe('Email address to invite'),
                  role: z.enum(ROLES).optional().describe('Workspace role (default: member)'),
                  team_ids: z.array(z.string()).optional().describe('Team UUIDs the person joins on accepting'),
                })
                .strict(),
            )
            .min(1)
            .max(MAX_INVITEES)
            .describe('The people to invite'),
        })
        .strict(),
    },
    async ({ workspace_id, people }) => {
      const invited: unknown[] = []
      const failed: { email: string; reason: string }[] = []
      const seen = new Set<string>()
      for (const person of people) {
        const email = person.email.toLowerCase()
        if (seen.has(email)) continue
        seen.add(email)
        try {
          const response = await client.post<{ data?: unknown }>(`/workspaces/${workspace_id}/invitations`, {
            invitation: { email: person.email, role: person.role ?? 'member', team_ids: person.team_ids ?? [] },
          })
          invited.push(response?.data ?? { email: person.email })
        } catch (err) {
          // The API's own words, without the protocol's error-code prefix.
          const reason = (err instanceof Error ? err.message : String(err)).replace(/^MCP error -?\d+: /, '')
          failed.push({ email: person.email, reason })
        }
      }
      const summary = { invited_count: invited.length, failed_count: failed.length, invited, failed }
      return { content: [{ type: 'text', text: JSON.stringify(summary, null, 2) }], isError: invited.length === 0 }
    },
  )
}
