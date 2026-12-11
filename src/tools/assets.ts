import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'
import { readImageFile } from '../image-file.js'

const base = (workspaceId: string) => `/workspaces/${workspaceId}/assets`

export function registerAssetTools(server: McpServer, client: OlliClient) {
  server.tool(
    'list_assets',
    'List assets in the workspace library. Supports pagination. A video uploaded in several sizes (16:9, 1:1, 9:16...) is listed once, as its main size; its other sizes are in the asset\'s sizes, with the networks each fits best.',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      type: z.string().optional().describe('Filter by asset_type; several as a comma list, e.g. "image,video"'),
      tag: z.string().optional().describe('Filter by tag'),
      q: z.string().optional().describe('Search query'),
      page: z.number().optional().describe('Page number (default: 1)'),
      per_page: z.number().optional().describe('Results per page (default: 25, max: 100)'),
    },
    async ({ workspace_id, page, per_page, ...filters }) => {
      const params = new URLSearchParams(
        Object.entries(filters).filter(([, v]) => v !== undefined) as [string, string][],
      )
      if (page !== undefined) params.set('page', String(page))
      if (per_page !== undefined) params.set('per_page', String(Math.min(per_page, 100)))
      const qs = params.size ? `?${params}` : ''
      const data = await client.get(`${base(workspace_id)}${qs}`)
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'get_asset',
    'Get a single asset',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Asset UUID'),
    },
    async ({ workspace_id, id }) => {
      const data = await client.get(`${base(workspace_id)}/${id}`)
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'create_asset',
    'Add an asset to the workspace library',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      name: z.string().describe('Asset name'),
      asset_type: z.string().describe('e.g. image, video, document'),
      url: z.string().url().describe('Public URL of the asset'),
      thumbnail_url: z.string().url().optional(),
      tags: z.array(z.string()).optional(),
    },
    async ({ workspace_id, ...params }) => {
      const data = await client.post(base(workspace_id), { asset: params })
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.registerTool(
    'upload_asset',
    {
      description:
        "Upload an image file on this computer to the workspace Library: PNG, JPEG, GIF or WebP, up to 5 MB. Returns the new asset; pass its id as media_asset_id to create_social_post, or attach it to a draft. Anyone with the asset's URL can view it. Use create_asset instead for an image already at a public URL.",
      inputSchema: z
        .object({
          workspace_id: z.string().describe('Workspace slug or UUID'),
          file_path: z.string().describe('Absolute path of the image file'),
          name: z.string().optional().describe('Asset name (default: the file name)'),
          tags: z.array(z.string()).optional(),
        })
        .strict(),
    },
    async ({ workspace_id, file_path, name, tags }) => {
      const { bytes, type, extension } = await readImageFile(file_path)
      const fileName = file_path.split(/[\\/]/).pop() || `image.${extension}`
      const form = new FormData()
      form.append('asset[file]', new Blob([bytes], { type }), `upload.${extension}`)
      form.append('asset[name]', name ?? fileName.replace(/\.[^.]+$/, ''))
      form.append('asset[asset_type]', 'image')
      for (const tag of tags ?? []) form.append('asset[tags][]', tag)
      const data = await client.postForm(base(workspace_id), form)
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'delete_asset',
    'Delete an asset from the library',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      id: z.string().describe('Asset UUID'),
    },
    async ({ workspace_id, id }) => {
      await client.delete(`${base(workspace_id)}/${id}`)
      return { content: [{ type: 'text', text: 'Asset deleted.' }] }
    },
  )

  server.tool(
    'merge_asset_sizes',
    'Group other videos into one video as its sizes (for example the 1:1 and 9:16 cuts of a 16:9 film), so the Library lists one video and each network can get the size that fits it. Returns the main video with all its sizes.',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      asset_id: z.string().describe('The main video asset UUID'),
      asset_ids: z.array(z.string()).min(1).describe('Video asset UUIDs to add as sizes'),
    },
    async ({ workspace_id, asset_id, asset_ids }) => {
      const data = await client.post(`${base(workspace_id)}/${asset_id}/renditions`, { asset_ids })
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'split_asset_size',
    'Take one size out of a video so the Library lists it as its own video again.',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      asset_id: z.string().describe('The main video asset UUID'),
      id: z.string().describe('The size (asset UUID) to take out'),
    },
    async ({ workspace_id, asset_id, id }) => {
      const data = await client.delete(`${base(workspace_id)}/${asset_id}/renditions/${id}`)
      return { content: [{ type: 'text', text: JSON.stringify(data ?? { ok: true }, null, 2) }] }
    },
  )

  server.tool(
    'make_main_asset_size',
    'Choose which size of a video the Library lists and shows first.',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      asset_id: z.string().describe('The current main video asset UUID'),
      id: z.string().describe('The size (asset UUID) to make main'),
    },
    async ({ workspace_id, asset_id, id }) => {
      const data = await client.patch(`${base(workspace_id)}/${asset_id}/renditions/${id}`, { main: true })
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )

  server.tool(
    'fetch_link_image',
    "Save the preview image of a web page (its og:image) to the Library as an image asset, for example to post a link with its own picture. Says so when the page has no usable image.",
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      url: z.string().url().describe('The page URL'),
    },
    async ({ workspace_id, url }) => {
      const data = await client.post(`${base(workspace_id)}/link_image`, { url })
      if (data === undefined) return { content: [{ type: 'text', text: 'That page has no preview image Olli can use.' }] }
      return { content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] }
    },
  )
}
