import { readFile, stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js'

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024

const IMAGE_TYPES = [
  { type: 'image/png', extension: 'png', signature: /^\x89PNG\r\n\x1a\n/ },
  { type: 'image/jpeg', extension: 'jpg', signature: /^\xff\xd8\xff/ },
  { type: 'image/gif', extension: 'gif', signature: /^GIF8[79]a/ },
  { type: 'image/webp', extension: 'webp', signature: /^RIFF[\s\S]{4}WEBP/ },
]

const refuse = (message: string) => new McpError(ErrorCode.InvalidParams, message)

/**
 * Reads a local image to upload. An agent chooses the path and the upload ends
 * up at a public URL, so only files that start like an image are accepted,
 * whatever their name. Error messages leave the path out.
 */
export async function readImageFile(path: string) {
  if (!isAbsolute(path)) throw refuse('file_path must be an absolute path')

  const info = await stat(path).catch(() => null)
  // Checked before reading: reading a pipe or device could block or never end.
  if (!info?.isFile()) throw refuse('No readable file at file_path')
  if (info.size > MAX_IMAGE_BYTES) throw refuse('The image is larger than 5 MB')

  const bytes = await readFile(path).catch(() => {
    throw refuse('No readable file at file_path')
  })
  const head = bytes.subarray(0, 12).toString('latin1')
  const image = IMAGE_TYPES.find(({ signature }) => signature.test(head))
  if (!image) throw refuse('The file is not a PNG, JPEG, GIF or WebP image')

  return { bytes, type: image.type, extension: image.extension }
}
