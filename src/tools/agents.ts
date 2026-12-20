import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'

const base = (workspaceId: string) => `/workspaces/${workspaceId}/agent_runs`
const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] })

const NEEDS_MODULE = 'The writing agents need the ai-agents module; otherwise the API refuses with a message to pass on.'

const AGENT_PLATFORMS = ['linkedin', 'twitter', 'facebook', 'instagram', 'threads', 'bluesky'] as const
const ANGLES = ['story', 'lesson', 'opinion', 'how_to', 'behind_the_scenes', 'news'] as const
const IMAGE_MODES = ['none', 'freeform', 'template'] as const

export function registerAgentTools(server: McpServer, client: OlliClient) {
  server.registerTool(
    'start_agent_run',
    {
      description: `Start a writing agent run: from a goal, and optionally source links or text, it writes a post for each platform. The run is queued and the call returns at once; check it with get_agent_run. The drafts it saves wait in Approvals/Drafts for a person to approve, and the run never publishes anything. With image freeform, Olli designs a one-off graphic for the post in Studio; with image template, it fills the ready Studio template image_template_id with copy for the post. Either way the image is attached to every draft the run saves, and each image uses one AI request. ${NEEDS_MODULE}`,
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          goal: z.string().min(1).describe('What the posts should achieve or say'),
          platforms: z.array(z.enum(AGENT_PLATFORMS)).min(1).describe('Networks to write for'),
          source_urls: z.array(z.string()).optional().describe('Links the agent should read and draw on'),
          source_texts: z.array(z.string()).optional().describe('Text the agent should draw on, such as notes or a transcript'),
          author_ids: z.array(z.string()).optional().describe('People whose voice the posts are written in'),
          campaign_id: z.string().optional().describe('Campaign UUID to file the drafts under'),
          angle: z.enum(ANGLES).optional().describe('How to approach the post'),
          image: z
            .enum(IMAGE_MODES)
            .optional()
            .describe('Picture for the post: none, freeform (a one-off Studio design) or template (needs image_template_id)'),
          image_template_id: z.string().optional().describe('Studio template UUID to fill; used only when image is template, and the template must be ready'),
        })
        .strict(),
    },
    async ({ workspace_id, goal, platforms, source_urls, source_texts, author_ids, campaign_id, angle, image, image_template_id }) => {
      const sources = [
        ...(source_urls ?? []).map((url) => ({ url })),
        ...(source_texts ?? []).map((text) => ({ text })),
      ]
      const brief: Record<string, unknown> = { goal, platforms }
      if (sources.length) brief.sources = sources
      if (author_ids?.length) brief.author_ids = author_ids
      if (campaign_id !== undefined) brief.campaign_id = campaign_id
      if (angle !== undefined) brief.angle = angle
      if (image !== undefined && image !== 'none') {
        if (image === 'template') {
          if (!image_template_id) throw new McpError(ErrorCode.InvalidParams, 'image_template_id is required when image is template')
          brief.image = { mode: image, template_id: image_template_id }
        } else {
          brief.image = { mode: image }
        }
      }
      return json(await client.post(base(workspace_id), { brief }))
    },
  )

  server.registerTool(
    'get_agent_run',
    {
      description: `Get one writing agent run: its brief, its status and the drafts it saved. Saved drafts wait in Approvals/Drafts; a run never publishes. ${NEEDS_MODULE}`,
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          id: z.string().describe('Agent run UUID'),
        })
        .strict(),
    },
    async ({ workspace_id, id }) => json(await client.get(`${base(workspace_id)}/${id}`)),
  )

  server.registerTool(
    'list_agent_runs',
    {
      description: `List writing agent runs in a workspace. Supports pagination. ${NEEDS_MODULE}`,
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          page: z.number().int().min(1).optional().describe('Page number (default: 1)'),
          per_page: z.number().int().min(1).max(100).optional().describe('Results per page (default: 25, max: 100)'),
        })
        .strict(),
    },
    async ({ workspace_id, page, per_page }) => {
      const params = new URLSearchParams()
      if (page !== undefined) params.set('page', String(page))
      if (per_page !== undefined) params.set('per_page', String(per_page))
      return json(await client.get(`${base(workspace_id)}${params.size ? `?${params}` : ''}`))
    },
  )
}
