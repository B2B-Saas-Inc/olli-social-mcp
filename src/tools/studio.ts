import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'
import { readImageFile } from '../image-file.js'

const base = (workspaceId: string) => `/workspaces/${workspaceId}/studio/templates`
const json = (data: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }] })

const PLAN =
  'Studio needs the Team or Custom plan and Studio turned on for the workspace; otherwise the API refuses with a message to pass on.'

const page = {
  page: z.number().int().min(1).optional().describe('Page number (default: 1)'),
  per_page: z.number().int().min(1).max(100).optional().describe('Results per page (default: 25)'),
}

const SIZES = ['1:1', '4:5', '9:16', '16:9'] as const
const ORIGINS = ['screenshot', 'prompt', 'blank', 'figma', 'agent'] as const

function pageQuery(pageNumber?: number, perPage?: number) {
  const params = new URLSearchParams()
  if (pageNumber !== undefined) params.set('page', String(pageNumber))
  if (perPage !== undefined) params.set('per_page', String(perPage))
  return params.size ? `?${params}` : ''
}

export function registerStudioTools(server: McpServer, client: OlliClient) {
  server.tool(
    'list_studio_templates',
    `List Studio templates: post designs, with fields (headline, body, image...) to fill in for each new post. A template can be read from a screenshot, designed from a prompt, started blank, or imported from Figma; its origin says which. A template is usable when its status is ready. One-off designs the writing agents made for a post (origin agent) are left out unless you ask for them. ${PLAN}`,
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      origin: z.enum(ORIGINS).optional().describe('Only templates made this way (agent: one-off designs made for a post)'),
      ...page,
    },
    async ({ workspace_id, origin, page: p, per_page }) => {
      const params = new URLSearchParams()
      if (origin !== undefined) params.set('origin', origin)
      if (p !== undefined) params.set('page', String(p))
      if (per_page !== undefined) params.set('per_page', String(per_page))
      return json(await client.get(`${base(workspace_id)}${params.size ? `?${params}` : ''}`))
    },
  )

  server.tool(
    'get_studio_template',
    `Get one Studio template with its definition: the canvas and the fields to fill, each with its key, kind and length limit. ${PLAN}`,
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Template UUID'),
    },
    async ({ workspace_id, id }) => json(await client.get(`${base(workspace_id)}/${id}`)),
  )

  server.registerTool(
    'create_studio_template',
    {
      description: `Make a Studio template from a screenshot of a post on this computer (PNG, JPEG or WebP, up to 5 MB here). Reading it takes a minute and uses AI credits: the template starts as processing, with origin screenshot; call get_studio_template until it is ready or failed. To start from a description, a blank canvas or a Figma frame instead, use generate_studio_template, create_blank_studio_template or import_studio_template_from_figma. ${PLAN}`,
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          file_path: z.string().describe('Absolute path of the screenshot'),
          name: z.string().optional().describe('Template name (default: from the file)'),
        })
        .strict(),
    },
    async ({ workspace_id, file_path, name }) => {
      const { bytes, type, extension } = await readImageFile(file_path)
      const form = new FormData()
      form.append('source_image', new Blob([bytes], { type }), `screenshot.${extension}`)
      if (name) form.append('name', name)
      return json(await client.postForm(base(workspace_id), form))
    },
  )

  server.registerTool(
    'generate_studio_template',
    {
      description: `Design a new Studio template from a description. When the prompt says it is for posts made from articles or an RSS feed, its layers come bound to the feed ({{title}}, {{image}} and the rest). Olli designs it in the background, about a minute, and it uses one AI request against the plan's monthly allowance. The template starts with status extracting and origin prompt; call get_studio_template until it is ready or failed. ${PLAN}`,
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          prompt: z.string().min(1).max(1000).describe('What the design should look like and say (up to 1000 characters)'),
          name: z.string().optional().describe('Template name'),
          size: z.enum(SIZES).optional().describe('Canvas shape (default: 1:1)'),
        })
        .strict(),
    },
    async ({ workspace_id, ...body }) => json(await client.post(`${base(workspace_id)}/generate`, body)),
  )

  server.registerTool(
    'create_blank_studio_template',
    {
      description: `Make an empty Studio template. It is ready at once with one starter text layer, and uses no AI request. Build it up with update_studio_template (its definition) or in the Studio editor. ${PLAN}`,
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          name: z.string().optional().describe('Template name'),
          size: z.enum(SIZES).optional().describe('Canvas shape (default: 1:1)'),
        })
        .strict(),
    },
    async ({ workspace_id, ...body }) => json(await client.post(`${base(workspace_id)}/blank`, body)),
  )

  server.registerTool(
    'import_studio_template_from_figma',
    {
      description: `Make a Studio template from one Figma frame. The person must have connected Figma first (get_figma_connection, get_figma_connect_link). Text, shapes and pictures become editable layers; anything else comes in as a flat picture. A feed token written in the frame ({{title}} in a text layer's words or name, {{image}} in a picture layer's name) binds that layer to the RSS feed. It uses no AI request. The template starts with status extracting and origin figma; call get_studio_template until it is ready or failed. ${PLAN}`,
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          url: z
            .string()
            .url()
            .describe('Figma link to one frame; it must contain node-id (in Figma, right-click the frame and choose Copy link to selection)'),
          name: z.string().optional().describe('Template name'),
        })
        .strict(),
    },
    async ({ workspace_id, ...body }) => json(await client.post(`${base(workspace_id)}/figma`, body)),
  )

  server.registerTool(
    'update_studio_template',
    {
      description: `Rename a Studio template, turn its brand kit on or off, or replace its definition (as get_studio_template returns it). ${PLAN}`,
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          id: z.string().describe('Template UUID'),
          name: z.string().optional(),
          use_brand_kit: z.boolean().optional().describe("Use the workspace's brand colors and fonts"),
          definition: z.record(z.string(), z.unknown()).optional().describe('The whole template definition'),
        })
        .strict(),
    },
    async ({ workspace_id, id, ...changes }) => json(await client.patch(`${base(workspace_id)}/${id}`, changes)),
  )

  server.tool(
    'delete_studio_template',
    `Delete a Studio template. Images already saved from it stay in the Library. ${PLAN}`,
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Template UUID'),
    },
    async ({ workspace_id, id }) => {
      await client.delete(`${base(workspace_id)}/${id}`)
      return { content: [{ type: 'text', text: 'Studio template deleted.' }] }
    },
  )

  server.tool(
    'duplicate_studio_template',
    `Copy a Studio template. ${PLAN}`,
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Template UUID'),
    },
    async ({ workspace_id, id }) => json(await client.post(`${base(workspace_id)}/${id}/duplicate`, {})),
  )

  server.tool(
    'retry_studio_template',
    `Try a failed template again: read its screenshot again or design it again from its prompt (one more AI request), or fetch its Figma frame again (no AI request). ${PLAN}`,
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Template UUID'),
    },
    async ({ workspace_id, id }) => json(await client.post(`${base(workspace_id)}/${id}/retry`, {})),
  )

  server.tool(
    'suggest_studio_copy',
    `Write values for a ready template's text fields about a topic, within each field's length limit, plus a post caption. Uses AI credits. Pass the values to save_studio_render once the image is made, or show them to the user to paste in the Studio editor. ${PLAN}`,
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Template UUID'),
      topic: z.string().describe('What the post is about'),
    },
    async ({ workspace_id, id, topic }) =>
      json(await client.post(`${base(workspace_id)}/${id}/suggest_copy`, { topic })),
  )

  server.tool(
    'list_studio_renders',
    `List the images saved from a Studio template, newest first, each with its Library asset and the values used. ${PLAN}`,
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Template UUID'),
      ...page,
    },
    async ({ workspace_id, id, page: p, per_page }) =>
      json(await client.get(`${base(workspace_id)}/${id}/renders${pageQuery(p, per_page)}`)),
  )

  server.registerTool(
    'save_studio_render',
    {
      description: `Save a filled-in Studio image to the Library. The PNG is drawn in the Olli Studio editor (the server does not draw it), so this uploads a PNG file already exported on this computer, with the values it was filled with. To make an image without drawing it yourself, use create_studio_image. With compose true and a caption, it also opens a draft with the image attached; the result's meta.draft_id names it. ${PLAN}`,
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          id: z.string().describe('Template UUID; the template must be ready'),
          file_path: z.string().describe('Absolute path of the exported PNG'),
          values: z.record(z.string(), z.unknown()).optional().describe('Field values, keyed by field key'),
          caption: z.string().optional().describe('Post text to go with the image'),
          compose: z.boolean().optional().describe('Also create a draft with the image (needs caption)'),
        })
        .strict(),
    },
    async ({ workspace_id, id, file_path, values, caption, compose }) => {
      const { bytes, type } = await readImageFile(file_path)
      if (type !== 'image/png') throw new McpError(ErrorCode.InvalidParams, 'Studio images must be PNG files')
      const form = new FormData()
      form.append('file', new Blob([bytes], { type }), 'studio.png')
      form.append('values', JSON.stringify(values ?? {}))
      if (caption !== undefined) form.append('caption', caption)
      if (compose !== undefined) form.append('compose', String(compose))
      return json(await client.postForm(`${base(workspace_id)}/${id}/renders`, form))
    },
  )

  server.registerTool(
    'create_studio_image',
    {
      description: `Draw an image from a ready Studio template on the server and save it to the Library. It uses the template's own size and the standard shapes. Fields left out of values keep the template's sample content. With feed_item_id, the layers bound to the RSS feed ({{title}}, {{image}} and the rest) take that item's words and picture first, and values go on top; get item ids from list_rss_feed_items, or pass "latest". No local file is needed, so this works on the hosted server too. With compose true it also opens a draft with the image attached: give a caption, or with a feed item the template's caption for it is used and the draft links to the item. The result's meta.draft_id names the draft, and the render's attributes.asset_id and attributes.image_url point to the image. ${PLAN}`,
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          id: z.string().describe('Template UUID; the template must be ready'),
          values: z
            .record(z.string(), z.unknown())
            .optional()
            .describe('Field values, keyed by field key: text, or {asset_id} for an image field'),
          feed_item_id: z
            .string()
            .optional()
            .describe('RSS item UUID to fill the feed-bound layers from, or "latest" for the newest item'),
          feed_id: z.string().optional().describe('With feed_item_id "latest": the RSS feed UUID to take the newest item of'),
          caption: z.string().optional().describe('Post text to go with the image'),
          compose: z.boolean().optional().describe('Also create a draft with the image (needs caption or feed_item_id)'),
        })
        .strict(),
    },
    async ({ workspace_id, id, ...body }) => json(await client.post(`${base(workspace_id)}/${id}/renders/draw`, body)),
  )
}
