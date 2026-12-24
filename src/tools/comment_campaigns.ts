import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'

// Comment to DM: a keyword comment on a Facebook Page or Instagram post is
// answered with a private message and a link. Roles, the module gate, what a
// campaign still needs and every send are the API's.
const campaigns = (workspaceId: string) => `/workspaces/${workspaceId}/comment_campaigns`
const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] })

const workspace = z.string().describe('Workspace slug or UUID')
const id = z.string().describe('UUID of the Comment to DM campaign')

const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const
// A private message to a member of the public cannot be taken back.
const SENDS = { readOnlyHint: false, destructiveHint: true, openWorldHint: true } as const
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const

const fields = {
  name: z.string().max(80).describe('Campaign name, for your team'),
  social_account_id: z.string().describe('UUID of the Facebook Page or Instagram professional account, from list_social_accounts'),
  post_external_id: z
    .string()
    .describe('To cover one post: its id from list_comment_campaign_posts. Leave out, or send an empty string, to cover every post'),
  post_title: z.string().describe('With post_external_id: the title of that post'),
  post_url: z.string().describe('With post_external_id: the url of that post'),
  keywords: z.array(z.string().max(50)).max(20).describe('Words in a comment that start it'),
  match_mode: z.enum(['contains', 'exact']).describe('contains: the keyword anywhere in the comment; exact: the comment is only the keyword'),
  asks: z
    .array(z.enum(['like', 'follow', 'share', 'send']))
    .describe(
      'Things to ask the person to do. Likes, shares and sends to a friend can only be asked for, never checked. Follow is checked on Instagram only, after the person replies. The link is never withheld',
    ),
  wait_for_reply: z.boolean().describe('Send opening_message first, and the link only after they reply'),
  opening_message: z.string().describe('First message, asking for a reply. Needed with wait_for_reply, or a follow ask on Instagram'),
  follow_message: z.string().describe('Instagram follow ask only: sent once if the person who replied does not follow. Their next reply gets the link'),
  message: z.string().describe('The private message that delivers the link. Plain text, no {a|b} syntax. 1,000 bytes at most with the link and asks'),
  link_url: z.string().max(500).describe('Link added under message; starts with http:// or https://'),
  public_reply: z
    .string()
    .max(500)
    .describe('Optional public reply under the comment. Accepts spintax such as {Sent|Just sent it}!, one wording picked per comment'),
}
const optional = Object.fromEntries(Object.entries(fields).map(([key, schema]) => [key, schema.optional()])) as {
  [K in keyof typeof fields]: z.ZodOptional<(typeof fields)[K]>
}

export function registerCommentCampaignTools(server: McpServer, client: OlliClient) {
  server.registerTool(
    'list_comment_campaigns',
    {
      description:
        "List the workspace's Comment to DM campaigns: whether each is on, what it sends, its counts (commented, delivered, waiting, failed) and what stops it being turned on (problems).",
      inputSchema: z.object({ workspace_id: workspace }).strict(),
      annotations: READ,
    },
    async ({ workspace_id }) => json(await client.get(campaigns(workspace_id))),
  )

  server.registerTool(
    'get_comment_campaign',
    {
      description: 'Read one Comment to DM campaign: its account, post, keywords, messages, counts and what stops it being turned on (problems).',
      inputSchema: z.object({ workspace_id: workspace, campaign_id: id }).strict(),
      annotations: READ,
    },
    async ({ workspace_id, campaign_id }) => json(await client.get(`${campaigns(workspace_id)}/${campaign_id}`)),
  )

  server.registerTool(
    'create_comment_campaign',
    {
      description:
        'Create a Comment to DM campaign (admins only): someone comments a keyword and gets a private message with a link. It is created off and sends nothing until enable_comment_campaign. problems in the result lists what stops it being turned on.',
      inputSchema: z.object({ workspace_id: workspace, ...optional, name: fields.name }).strict(),
      annotations: WRITE,
    },
    async ({ workspace_id, ...comment_campaign }) => json(await client.post(campaigns(workspace_id), { comment_campaign })),
  )

  server.registerTool(
    'update_comment_campaign',
    {
      description:
        'Change a Comment to DM campaign (admins only). Give only what changes. On a campaign that is on, a change is used for the messages sent from then on, so show the user the new wording and get their yes first. Changing the account, or leaving something needed missing, turns it off; check enabled and problems in the result.',
      inputSchema: z.object({ workspace_id: workspace, campaign_id: id, ...optional }).strict(),
      annotations: SENDS,
    },
    async ({ workspace_id, campaign_id, ...comment_campaign }) =>
      json(await client.patch(`${campaigns(workspace_id)}/${campaign_id}`, { comment_campaign })),
  )

  server.registerTool(
    'enable_comment_campaign',
    {
      description:
        'Turn a Comment to DM campaign on (admins only). From then on Olli sends real private messages to members of the public who comment a keyword, with no further human step. Show the user the campaign (account, post, keywords, every message) and get their yes first. Refused, with the problems, if it is not ready.',
      inputSchema: z.object({ workspace_id: workspace, campaign_id: id }).strict(),
      annotations: SENDS,
    },
    async ({ workspace_id, campaign_id }) => json(await client.post(`${campaigns(workspace_id)}/${campaign_id}/enable`, {})),
  )

  server.registerTool(
    'disable_comment_campaign',
    {
      description: 'Turn a Comment to DM campaign off (admins only). Its settings and people list are kept.',
      inputSchema: z.object({ workspace_id: workspace, campaign_id: id }).strict(),
      annotations: WRITE,
    },
    async ({ workspace_id, campaign_id }) => json(await client.post(`${campaigns(workspace_id)}/${campaign_id}/disable`, {})),
  )

  server.registerTool(
    'delete_comment_campaign',
    {
      description:
        'Delete a Comment to DM campaign (admins only). This also removes its people list, and anyone still waiting will not get the link. To stop it and keep them, use disable_comment_campaign.',
      inputSchema: z.object({ workspace_id: workspace, campaign_id: id }).strict(),
      annotations: DESTRUCTIVE,
    },
    async ({ workspace_id, campaign_id }) => {
      await client.delete(`${campaigns(workspace_id)}/${campaign_id}`)
      return json({ deleted: true, campaign_id })
    },
  )

  server.registerTool(
    'list_comment_campaign_contacts',
    {
      description:
        'List the people in a Comment to DM campaign, newest comment first: name, status, followed (Instagram follow check), any error and when they commented, replied and got the link.',
      inputSchema: z
        .object({
          workspace_id: workspace,
          campaign_id: id,
          page: z.number().int().min(1).optional().describe('Page number (default 1)'),
          per_page: z.number().int().min(1).max(100).optional().describe('People per page (default 25, max 100)'),
        })
        .strict(),
      annotations: READ,
    },
    async ({ workspace_id, campaign_id, page, per_page }) => {
      const qs = new URLSearchParams()
      if (page) qs.set('page', String(page))
      if (per_page) qs.set('per_page', String(per_page))
      const suffix = qs.size ? `?${qs}` : ''
      return json(await client.get(`${campaigns(workspace_id)}/${campaign_id}/contacts${suffix}`))
    },
  )

  server.registerTool(
    'list_comment_campaign_posts',
    {
      description:
        "List a Facebook Page or Instagram account's recent posts (id, title, url), to choose the post a Comment to DM campaign covers (admins only).",
      inputSchema: z.object({ workspace_id: workspace, social_account_id: fields.social_account_id }).strict(),
      // The posts are read from Meta.
      annotations: { ...READ, openWorldHint: true },
    },
    async ({ workspace_id, social_account_id }) =>
      json(await client.get(`${campaigns(workspace_id)}/posts?${new URLSearchParams({ social_account_id })}`)),
  )
}
