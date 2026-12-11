import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'
import { MENTION_RULE, SOCIAL_NETWORKS, X_RULE } from '../constants.js'

/** UTM parameters a post may set (ShortLinks::Utm::PARAMETERS). */
const UTM_PARAMETERS = [
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_marketing_tactic',
  'utm_source_platform', 'utm_creative_format', 'utm_id',
] as const

const base = (workspaceId: string) => `/workspaces/${workspaceId}`
const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] })

// What one network may change (versions in SocialPostsController); the API
// refuses any other field.
const shared = {
  content: z.string().optional().describe('Text for this network; replaces the shared content'),
  media_asset_id: z.string().optional().describe('Library asset for this network; an empty string sends none'),
  replies: z.array(z.string()).optional().describe('Thread replies after the post'),
}
const withAltText = { ...shared, alt_text: z.string().optional().describe('Image description') }
const youtube = {
  ...shared,
  title: z.string().optional().describe('Video title'),
  visibility: z.enum(['public', 'unlisted', 'private']).optional(),
  made_for_kids: z.boolean().optional(),
  thumbnail_asset_id: z.string().optional().describe('Thumbnail image asset'),
}
const versions = z
  .object({
    linkedin: z.object(shared).strict(),
    twitter: z.object(shared).strict(),
    facebook: z.object(shared).strict(),
    instagram: z.object(shared).strict(),
    threads: z.object(withAltText).strict(),
    bluesky: z.object(withAltText).strict(),
    youtube: z.object(youtube).strict(),
  } satisfies Record<(typeof SOCIAL_NETWORKS)[number], z.ZodTypeAny>)
  .partial()
  .strict()

export function registerSocialPostingTools(server: McpServer, client: OlliClient) {
  server.tool(
    'list_social_accounts',
    'List the social accounts the API key owner can publish to: their own profiles and, for admins, the company pages. Each has an id to pass to create_social_post or publish_draft as social_account_id, its network, and whether it is connected.',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      include_all: z.boolean().optional().describe("Admins only: also list other members' accounts"),
    },
    async ({ workspace_id, include_all }) => {
      const qs = include_all ? '?include_all=true' : ''
      return json(await client.get(`${base(workspace_id)}/social_accounts${qs}`))
    },
  )

  server.registerTool(
    'create_social_post',
    {
      description:
        `Publish or schedule one post to one or more social accounts (from list_social_accounts) in a single call, one calendar event per account. Without scheduled_for it publishes now. A scheduled time outside the workspace's posting windows is refused, or scheduled with an outside_posting_window warning in meta.warnings: tell the user. If any account rejects the post, nothing is created and the error says why. versions changes the text, file or thread for one network. Links in the text are shortened with the workspace's link settings unless link_settings says otherwise. ${MENTION_RULE} ${X_RULE}`,
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          social_account_ids: z.array(z.string()).min(1).describe('Accounts to post to'),
          content: z.string().describe('Post text shared by every account'),
          scheduled_for: z.string().optional().describe('ISO 8601 time to publish at; omit to publish now'),
          media_asset_id: z.string().optional().describe('Library image or video to attach'),
          fit_media_sizes: z
            .boolean()
            .optional()
            .describe(
              'For a video with several sizes (see list_assets), send each network the size that fits it best. Off by default: the file is sent as given.',
            ),
          campaign_id: z.string().optional(),
          versions: versions.optional().describe('What differs for one network, keyed by network'),
          link_settings: z
            .object({
              shorten: z.boolean().optional().describe('Shorten links in this post (default: workspace setting)'),
              skip: z.array(z.string()).optional().describe('URLs to leave as they are'),
              utm: z
                .record(
                  z.enum(UTM_PARAMETERS),
                  z.object({ value: z.string(), override: z.boolean().optional() }).strict(),
                )
                .optional()
                .describe(
                  "This post's own UTM values, over the workspace's (see get_short_link_settings). Values may use fields such as {network} or {campaign}.",
                ),
            })
            .strict()
            .optional(),
        })
        .strict(),
    },
    async ({ workspace_id, ...post }) => json(await client.post(`${base(workspace_id)}/social_posts`, post)),
  )
}
