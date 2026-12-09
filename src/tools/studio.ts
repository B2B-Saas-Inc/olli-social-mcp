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

function pageQuery(pageNumber?: number, perPage?: number) {
  const params = new URLSearchParams()
  if (pageNumber !== undefined) params.set('page', String(pageNumber))
  if (perPage !== undefined) params.set('per_page', String(perPage))
  return params.size ? `?${params}` : ''
}

export function registerStudioTools(server: McpServer, client: OlliClient) {
  server.tool(
    'list_studio_templates',
    `List Studio templates: post designs read from a screenshot, with fields (headline, body, image...) to fill in for each new post. A template is usable when its status is ready. ${PLAN}`,
    { workspace_id: z.string().describe('Workspace slug or UUID'), ...page },
    async ({ workspace_id, page: p, per_page }) => json(await client.get(`${base(workspace_id)}${pageQuery(p, per_page)}`)),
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
      description: `Make a Studio template from a screenshot of a post on this computer (PNG, JPEG or WebP, up to 5 MB here). Reading it takes a minute and uses AI credits: the template starts as processing; call get_studio_template until it is ready or failed. ${PLAN}`,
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
    `Read a failed template's screenshot again. Uses AI credits. ${PLAN}`,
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
      description: `Save a filled-in Studio image to the Library. The PNG is drawn in the Olli Studio editor (the server does not draw it), so this uploads a PNG file already exported on this computer, with the values it was filled with. With compose true and a caption, it also opens a draft with the image attached; the result's meta.draft_id names it. ${PLAN}`,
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
}
