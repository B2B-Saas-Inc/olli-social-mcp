import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { open, stat } from 'node:fs/promises'
import { isAbsolute } from 'node:path'
import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js'

export const MAX_VIDEO_BYTES = 500 * 1024 * 1024

const refuse = (message: string) => new McpError(ErrorCode.InvalidParams, message)

/** The video type a file's first bytes show, or null. A name or extension decides nothing. */
export function videoTypeOf(head: Buffer): { type: string; extension: string } | null {
  // MP4 and MOV: a size, then "ftyp" and a brand. "qt  " is QuickTime.
  if (head.length >= 12 && head.subarray(4, 8).toString('latin1') === 'ftyp') {
    return head.subarray(8, 12).toString('latin1') === 'qt  '
      ? { type: 'video/quicktime', extension: 'mov' }
      : { type: 'video/mp4', extension: 'mp4' }
  }
  // WebM: the EBML header.
  if (head.length >= 4 && head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3) {
    return { type: 'video/webm', extension: 'webm' }
  }
  return null
}

/**
 * Inspects a local video to upload without reading it all into memory: the
 * size, the type its bytes show and its base64 MD5. The path is chosen by an
 * agent and the file ends up in a workspace library, so only files that start
 * like a video are accepted. Error messages leave the path out.
 */
export async function inspectVideoFile(path: string) {
  if (!isAbsolute(path)) throw refuse('file_path must be an absolute path')
  const info = await stat(path).catch(() => null)
  // Checked before reading: reading a pipe or device could block or never end.
  if (!info?.isFile()) throw refuse('No readable file at file_path')
  if (info.size === 0) throw refuse('The file is empty')
  if (info.size > MAX_VIDEO_BYTES) throw refuse('The video is larger than 500 MB')

  const handle = await open(path, 'r').catch(() => {
    throw refuse('No readable file at file_path')
  })
  let head: Buffer
  try {
    const buffer = Buffer.alloc(16)
    const { bytesRead } = await handle.read(buffer, 0, 16, 0)
    head = buffer.subarray(0, bytesRead)
  } finally {
    await handle.close()
  }
  const video = videoTypeOf(head)
  if (!video) throw refuse('The file is not an MP4, MOV or WebM video')

  const hash = createHash('md5')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return { ...video, size: info.size, checksum: hash.digest('base64') }
}

/** A stream of the file for the request body; the size is what was inspected. */
export function videoStream(path: string) {
  return createReadStream(path)
}
