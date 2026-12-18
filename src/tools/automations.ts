import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'

// Automations (app spec 7, 12.2, 13.3): an RSS item or a signed webhook becomes
// a Studio image and a post, scheduled or held for an admin. Roles, the module
// gate and the run steps are the API's. A webhook secret comes back only from
// create_automation and rotate_automation_secret, once (13.2 rule 6).
const automations = (workspaceId: string) => `/workspaces/${workspaceId}/automations`
const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] })

const workspace = z.string().describe('Workspace slug or UUID')
const id = z.string().describe('UUID of the automation')

const READ = { readOnlyHint: true, destructiveHint: false, openWorldHint: false } as const
const WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false } as const
// Turning one on, or approving a held draft, lets posts go out with no further human step.
const POSTS = { readOnlyHint: false, destructiveHint: false, openWorldHint: true } as const
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, openWorldHint: false } as const

const fields = {
  name: z.string().max(80).describe('Automation name'),
  trigger_type: z.enum(['rss_item', 'webhook']).describe('What starts it: a new item in an RSS feed, or a signed webhook'),
  rss_feed_id: z.string().describe('For rss_item: UUID of the RSS feed'),
  studio_template_id: z.string().describe('UUID of the Studio template the image is made from'),
  campaign_id: z.string().describe('UUID of the campaign the post is written from'),
  prompt_mode: z.enum(['rotate', 'first']).describe("rotate: each of the campaign's prompts in turn; first: its first prompt only"),
  social_account_ids: z.array(z.string()).describe('UUIDs of the connected accounts it posts to'),
  schedule_mode: z
    .enum(['next_open_slot', 'next_weekday_9am', 'immediately'])
    .describe('When the post goes out: the next open posting slot, 9:00 AM the next weekday, or at once'),
  hold_for_approval: z.boolean().describe('Save the post as a draft waiting for an admin instead of scheduling it'),
  field_map: z
    .object({ title: z.string(), url: z.string(), summary: z.string(), image_url: z.string() })
    .partial()
    .describe('For webhook: the body field names to read title, url, summary and image_url from'),
}
const optional = Object.fromEntries(Object.entries(fields).map(([key, schema]) => [key, schema.optional()])) as {
  [K in keyof typeof fields]: z.ZodOptional<(typeof fields)[K]>
}

export function registerAutomationTools(server: McpServer, client: OlliClient) {
  server.registerTool(
    'list_automations',
    {
      description:
        "List the workspace's automations, each with its sentence (summary), whether it is on, and what stops it being turned on (problems). meta gives how many are on and the runs this month.",
      inputSchema: z.object({ workspace_id: workspace }).strict(),
      annotations: READ,
    },
    async ({ workspace_id }) => json(await client.get(automations(workspace_id))),
  )

  server.registerTool(
    'get_automation',
    {
      description: 'Read one automation: its steps, its sentence, its webhook address (never the secret) and what stops it being turned on.',
      inputSchema: z.object({ workspace_id: workspace, automation_id: id }).strict(),
      annotations: READ,
    },
    async ({ workspace_id, automation_id }) => json(await client.get(`${automations(workspace_id)}/${automation_id}`)),
  )

  server.registerTool(
    'create_automation',
    {
      description:
        'Create an automation (admins only). It is created off; turn it on with enable_automation. A webhook automation returns its signing secret once, in meta.webhook_secret: give it to the user and do not repeat it.',
      inputSchema: z.object({ workspace_id: workspace, ...optional, name: fields.name, trigger_type: fields.trigger_type }).strict(),
      annotations: WRITE,
    },
    async ({ workspace_id, ...automation }) => json(await client.post(automations(workspace_id), { automation })),
  )

  server.registerTool(
    'update_automation',
    {
      description:
        'Change an automation (admins only). Give only what changes. An enabled automation that can no longer run is turned off, with a warning in meta.warnings.',
      inputSchema: z.object({ workspace_id: workspace, automation_id: id, ...optional }).strict(),
      annotations: WRITE,
    },
    async ({ workspace_id, automation_id, ...automation }) =>
      json(await client.patch(`${automations(workspace_id)}/${automation_id}`, { automation })),
  )

  server.registerTool(
    'enable_automation',
    {
      description:
        'Turn an automation on (admins only). From then on it posts without a further human step, unless Hold for approval is ticked. Show the user its sentence and get their go-ahead first. Refused with the list of problems if a step is not set up.',
      inputSchema: z.object({ workspace_id: workspace, automation_id: id }).strict(),
      annotations: POSTS,
    },
    async ({ workspace_id, automation_id }) => json(await client.post(`${automations(workspace_id)}/${automation_id}/enable`, {})),
  )

  server.registerTool(
    'disable_automation',
    {
      description: 'Turn an automation off (admins only).',
      inputSchema: z.object({ workspace_id: workspace, automation_id: id }).strict(),
      annotations: WRITE,
    },
    async ({ workspace_id, automation_id }) => json(await client.post(`${automations(workspace_id)}/${automation_id}/disable`, {})),
  )

  server.registerTool(
    'test_automation',
    {
      description:
        'Test an automation (admins only): run it on the newest item, or a sample webhook body. It saves a draft and schedules nothing. The run finishes in the background; read it with list_automation_runs.',
      inputSchema: z.object({ workspace_id: workspace, automation_id: id }).strict(),
      annotations: WRITE,
    },
    async ({ workspace_id, automation_id }) => json(await client.post(`${automations(workspace_id)}/${automation_id}/test`, {})),
  )

  server.registerTool(
    'list_automation_runs',
    {
      description: "List an automation's runs, newest first: what each produced (outcome), or the step that failed and why.",
      inputSchema: z
        .object({
          workspace_id: workspace,
          automation_id: id,
          page: z.number().int().min(1).optional().describe('Page number (default 1)'),
          per_page: z.number().int().min(1).max(100).optional().describe('Runs per page (default 25, max 100)'),
        })
        .strict(),
      annotations: READ,
    },
    async ({ workspace_id, automation_id, page, per_page }) => {
      const qs = new URLSearchParams()
      if (page) qs.set('page', String(page))
      if (per_page) qs.set('per_page', String(per_page))
      const suffix = qs.size ? `?${qs}` : ''
      return json(await client.get(`${automations(workspace_id)}/${automation_id}/runs${suffix}`))
    },
  )

  server.registerTool(
    'delete_automation',
    {
      description: 'Delete an automation and its run history (admins only). Posts it already scheduled stay scheduled.',
      inputSchema: z.object({ workspace_id: workspace, automation_id: id }).strict(),
      annotations: DESTRUCTIVE,
    },
    async ({ workspace_id, automation_id }) => {
      await client.delete(`${automations(workspace_id)}/${automation_id}`)
      return json({ deleted: true, automation_id })
    },
  )

  server.registerTool(
    'rotate_automation_secret',
    {
      description:
        "Replace a webhook automation's signing secret (admins only). The old one stops working at once. The new secret is returned once, in meta.webhook_secret: give it to the user and do not repeat it.",
      inputSchema: z.object({ workspace_id: workspace, automation_id: id }).strict(),
      // The old secret stops working at once and cannot be brought back.
      annotations: { ...WRITE, destructiveHint: true },
    },
    async ({ workspace_id, automation_id }) =>
      json(await client.post(`${automations(workspace_id)}/${automation_id}/rotate_secret`, {})),
  )

  server.registerTool(
    'approve_draft',
    {
      description:
        "Approve a draft a held automation wrote (admins only). It is scheduled on the automation's accounts at the planned slot, or the next open slot if that time has passed. Outside-window warnings come back in meta.warnings.",
      inputSchema: z.object({ workspace_id: workspace, draft_id: z.string().describe('UUID of the waiting draft') }).strict(),
      annotations: POSTS,
    },
    async ({ workspace_id, draft_id }) => json(await client.post(`/workspaces/${workspace_id}/drafts/${draft_id}/approve`, {})),
  )
}
