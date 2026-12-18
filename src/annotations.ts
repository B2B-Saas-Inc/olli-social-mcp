/**
 * Gives every tool a title and the hints assistants use to decide what needs
 * the user's confirmation. Claude's and ChatGPT's directories both require
 * them on every tool. They are derived from the tool's name, with the
 * exceptions listed here, so a new tool cannot ship without them.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js'

/** Names that only read. */
const READ_ONLY = /^(list|get|search|preview|check)_/
const READ_ONLY_NAMES = new Set(['choose_social_accounts'])

/** Named like a read, but it makes the domain active once its DNS is ready. */
const WRITES_DESPITE_NAME = new Set(['check_short_link_domain'])

/** Names that remove something or cut off access. */
const DESTRUCTIVE = /^(delete|remove|disconnect|revoke|rotate)_/

/** An update replaces what was there, and the earlier value cannot be brought back. */
const OVERWRITES = /^update_/

/** Tools that look up a domain's public DNS records. */
const CHECKS_DNS = new Set(['verify_domain', 'check_short_link_domain'])

/**
 * Tools that put something in public or send it to a person. A published post
 * or a sent message cannot be taken back, so these ask for confirmation like
 * a deletion does.
 */
const SENDS = new Set([
  'create_social_post',
  'publish_draft',
  'schedule_draft',
  'approve_draft',
  'create_calendar_event',
  'update_calendar_event',
  'create_invitation',
  'invite_members',
  'reply_to_linkedin_conversation',
  'reply_to_ticket',
  'create_support_ticket',
  'create_amplification_post',
  'test_automation',
])

/** Tools that read from or write to somewhere other than Olli. */
const OPEN_WORLD = /^(sync|fetch|search|preview|clip)_|linkedin|mention/

/** Short words that stay upper-case in a title. */
const ACRONYMS: Record<string, string> = { ai: 'AI', icp: 'ICP', icps: 'ICPs', rss: 'RSS', x: 'X', utm: 'UTM', url: 'URL' }

export function titleFor(name: string): string {
  const words = name.split('_').map((word) => ACRONYMS[word] ?? word)
  words[0] = words[0].charAt(0).toUpperCase() + words[0].slice(1)
  return words.join(' ').replace(/\blinkedin\b/gi, 'LinkedIn').replace(/\bbluesky\b/gi, 'Bluesky')
}

export function annotationsFor(name: string): ToolAnnotations {
  const readOnly = (READ_ONLY.test(name) || READ_ONLY_NAMES.has(name)) && !WRITES_DESPITE_NAME.has(name)
  const sends = SENDS.has(name)
  return {
    title: titleFor(name),
    readOnlyHint: readOnly,
    destructiveHint: !readOnly && (DESTRUCTIVE.test(name) || OVERWRITES.test(name) || sends),
    idempotentHint: readOnly,
    openWorldHint: sends || CHECKS_DNS.has(name) || OPEN_WORLD.test(name),
  }
}

interface RegisteredToolHandle {
  title?: string
  annotations?: ToolAnnotations
  update(updates: { title?: string; annotations?: ToolAnnotations }): void
}

/** Call once, after every tool is registered. Hints a tool set itself are kept. */
export function annotateTools(server: McpServer): void {
  // The SDK has no public way to list registered tools.
  const tools = (server as unknown as { _registeredTools: Record<string, RegisteredToolHandle> })._registeredTools
  for (const [name, tool] of Object.entries(tools)) {
    const derived = annotationsFor(name)
    const annotations = { ...derived, ...tool.annotations }
    // Holds for every update, including tools that set their own hints.
    if (OVERWRITES.test(name)) annotations.destructiveHint = true
    tool.update({ title: tool.title ?? derived.title, annotations })
  }
}
