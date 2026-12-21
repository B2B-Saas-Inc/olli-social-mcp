import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { Readable } from 'node:stream'
import type { OlliClient } from '../client.js'
import { inspectVideoFile, videoStream } from '../video-file.js'
import { readImageFile } from '../image-file.js'

const base = (workspaceId: string) => `/workspaces/${workspaceId}/assets`

const text = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] })

/** A value inside single quotes for a POSIX shell. */
const shellQuote = (value: string) => `'${value.replace(/'/g, `'\\''`)}'`

interface Upload { signed_id: string; url: string; headers: Record<string, string>; max_bytes: number }

/** Asks the API for a short-lived address to PUT a video to. */
async function startUpload(client: OlliClient, workspaceId: string, upload: Record<string, unknown>) {
  const response = await client.post<{ data: Upload }>(`${base(workspaceId)}/start_upload`, { upload })
  return response.data
}

const finishUpload = (client: OlliClient, workspaceId: string, signedId: string, name?: string, tags?: string[]) =>
  client.post(`${base(workspaceId)}/finish_upload`, { signed_id: signedId, name, tags })

export function registerAssetTools(server: McpServer, client: OlliClient, { hosted = false }: { hosted?: boolean } = {}) {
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
    'Add a link-only entry to the workspace library. It has no uploaded file, so a video added this way cannot be attached to a post. For a video use upload_asset, or import_asset_from_url when it is already at a public link.',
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

  server.tool(
    'import_asset_from_url',
    'Have Olli download a video (MP4, MOV or WebM, up to 500 MB) from a public link and store it in the workspace Library as a real file. Unlike create_asset, the result can be attached to posts. The download runs in the background: the asset shows preview_status "pending" and no file_url until it finishes, or "failed" if the link did not give a video. Only public http(s) links to the video file itself work; links that need a sign-in or open a web page do not.',
    {
      workspace_id: z.string().describe('Workspace slug or UUID'),
      url: z.string().url().describe('Public link to the video file itself, not a web page'),
      name: z.string().optional().describe('Asset name (default: the file name in the link)'),
      tags: z.array(z.string()).optional(),
    },
    async ({ workspace_id, ...params }) => text(await client.post(`${base(workspace_id)}/import`, params)),
  )

  if (hosted) {
    // The hosted server cannot read the user's disk, so a video goes straight to
    // storage: this tool hands out an upload address, the assistant (or the
    // user) PUTs the file there, and this tool is called again to finish.
    server.registerTool(
      'upload_asset',
      {
        description:
          'Upload a video (MP4, MOV or WebM, up to 500 MB) to the workspace Library in two steps. Step 1: call with file_name, content_type, byte_size and checksum (the base64 MD5 of the file: `openssl md5 -binary FILE | base64`). It returns a one-time upload address and a ready-to-run curl command; PUT the file there from wherever the file is (the address expires in 5 minutes). Step 2: call again with signed_id (and optionally name and tags) to create the asset. Returns the new asset; pass its id as media_asset_id to create_social_post, or attach it to a draft. If the video is already at a public link, use import_asset_from_url instead. For an image at a public URL, use create_asset.',
        inputSchema: z
          .object({
            workspace_id: z.string().describe('Workspace slug or UUID'),
            file_name: z.string().optional().describe('Step 1: the video file name, e.g. m01.mp4'),
            content_type: z.enum(['video/mp4', 'video/quicktime', 'video/webm']).optional().describe('Step 1'),
            byte_size: z.number().int().positive().optional().describe('Step 1: the file size in bytes'),
            checksum: z.string().optional().describe('Step 1: base64 MD5 digest of the file'),
            signed_id: z.string().optional().describe('Step 2: the signed_id returned by step 1, after the file was uploaded'),
            name: z.string().optional().describe('Step 2: asset name (default: the file name)'),
            tags: z.array(z.string()).optional().describe('Step 2'),
          })
          .strict(),
      },
      async ({ workspace_id, file_name, content_type, byte_size, checksum, signed_id, name, tags }) => {
        if (signed_id) return text(await finishUpload(client, workspace_id, signed_id, name, tags))
        if (!file_name || !content_type || !byte_size || !checksum) {
          throw new McpError(ErrorCode.InvalidParams, 'Step 1 needs file_name, content_type, byte_size and checksum; step 2 needs signed_id.')
        }
        const upload = await startUpload(client, workspace_id, { filename: file_name, content_type, byte_size, checksum })
        const headers = Object.entries(upload.headers).map(([key, value]) => `-H ${shellQuote(`${key}: ${value}`)}`).join(' ')
        return text({
          signed_id: upload.signed_id,
          upload_url: upload.url,
          upload_headers: upload.headers,
          curl: `curl -X PUT ${shellQuote(upload.url)} ${headers} --data-binary @${shellQuote(file_name)}`,
          next_step: `Upload the file with the curl command (change the path after @ to where the file is), then call upload_asset again with workspace_id and signed_id "${upload.signed_id}". The address expires in 5 minutes.`,
        })
      },
    )
  } else {
    server.registerTool(
      'upload_asset',
      {
        description:
          "Upload a file on this computer to the workspace Library: an image (PNG, JPEG, GIF or WebP, up to 5 MB) or a video (MP4, MOV or WebM, up to 500 MB). Returns the new asset; pass its id as media_asset_id to create_social_post, or attach it to a draft. Anyone with the asset's URL can view it. Use create_asset instead for an image already at a public URL, or import_asset_from_url for a video at a public link.",
        inputSchema: z
          .object({
            workspace_id: z.string().describe('Workspace slug or UUID'),
            file_path: z.string().describe('Absolute path of the image or video file'),
            name: z.string().optional().describe('Asset name (default: the file name)'),
            tags: z.array(z.string()).optional(),
          })
          .strict(),
      },
      async ({ workspace_id, file_path, name, tags }) => {
        const fileName = file_path.split(/[\\/]/).pop() || 'upload'
        const assetName = name ?? fileName.replace(/\.[^.]+$/, '')
        // A video is sent straight to storage in one streamed request; an image is small enough to post.
        const video = await inspectVideoFile(file_path).catch((err) => {
          if (err instanceof McpError && /not an MP4, MOV or WebM/.test(err.message)) return null
          throw err
        })
        if (video) {
          const upload = await startUpload(client, workspace_id, {
            filename: fileName, content_type: video.type, byte_size: video.size, checksum: video.checksum,
          })
          let response: Response
          try {
            response = await fetch(upload.url, {
              method: 'PUT',
              headers: { ...upload.headers, 'Content-Length': String(video.size) },
              body: Readable.toWeb(videoStream(file_path)) as unknown as BodyInit,
              // Node needs to be told a streamed request body is sent half-duplex.
              duplex: 'half',
            } as RequestInit)
          } catch (err) {
            throw new McpError(ErrorCode.InternalError, `Upload failed: ${err instanceof Error ? err.message : String(err)}`)
          }
          if (!response.ok) throw new McpError(ErrorCode.InternalError, `Upload failed: storage answered HTTP ${response.status}`)
          return text(await finishUpload(client, workspace_id, upload.signed_id, assetName, tags))
        }

        const { bytes, type, extension } = await readImageFile(file_path)
        const form = new FormData()
        form.append('asset[file]', new Blob([bytes], { type }), `upload.${extension}`)
        form.append('asset[name]', assetName)
        form.append('asset[asset_type]', 'image')
        for (const tag of tags ?? []) form.append('asset[tags][]', tag)
        return text(await client.postForm(base(workspace_id), form))
      },
    )
  }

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
