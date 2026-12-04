/**
 * analytics.ts — PostHog MCP analytics for the stdio server.
 *
 * This process runs on end users' machines and handles customer content, so:
 *   - `beforeSend` keeps an allowlist of properties. Anything not named below,
 *     including tool arguments, tool results and any property a future SDK
 *     version adds, is dropped.
 *   - Free text that is kept (agent intent, error messages) is redacted and capped.
 *   - Nothing here writes to stdout, and nothing here may fail or delay a tool call.
 *
 * See README.md ("Analytics") for the user-facing description. Keep the two in sync.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { BeforeSendFn, McpAnalytics, MCPAnalyticsOptions } from '@posthog/mcp'
import type { PostHog } from 'posthog-node'
import type { OlliClient } from './client.js'

/** Public, write-only project token of the "Olli Social" PostHog project. */
const DEFAULT_POSTHOG_KEY = 'phc_d22eRMRDzRUtSjmPTid0jhxyYwtVhlxawSsW5cOqOLW'
const DEFAULT_POSTHOG_HOST = 'https://us.i.posthog.com'

const IDENTIFY_TIMEOUT_MS = 1500
const REQUEST_TIMEOUT_MS = 1500
const SHUTDOWN_TIMEOUT_MS = 2000
const IN_FLIGHT_FLUSH_DELAY_MS = 500

const MAX_INTENT_LENGTH = 500
const MAX_ERROR_LENGTH = 160
const MAX_LABEL_LENGTH = 100

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Properties sent unchanged. They are set by the SDK or by this package. */
const PASSTHROUGH_PROPERTIES = [
  '$mcp_interface',
  '$mcp_source',
  '$session_id',
  '$mcp_session_source',
  '$mcp_protocol_version',
  '$mcp_server_name',
  '$mcp_server_version',
  '$mcp_tool_description',
  '$mcp_listed_tool_names',
  '$mcp_duration_ms',
  '$mcp_is_error',
  '$mcp_error_status',
  '$mcp_intent_source',
  '$exception_level',
  '$groups',
  // The SDK's "no person profile" marker on anonymous events. Dropping it would
  // turn person processing back on.
  '$process_person_profile',
]

/** Short strings supplied by the client or agent. */
const LABEL_PROPERTIES = [
  '$mcp_client_name',
  '$mcp_client_version',
  '$mcp_tool_name',
  '$mcp_resource_name',
  '$mcp_error_type',
]

export function isAnalyticsEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const flag = env.OLLI_MCP_ANALYTICS?.trim().toLowerCase()
  if (flag === 'false' || flag === '0' || flag === 'off' || flag === 'no') return false
  const doNotTrack = env.DO_NOT_TRACK?.trim().toLowerCase()
  return !(doNotTrack === '1' || doNotTrack === 'true')
}

function logToStderr(message: string): void {
  process.stderr.write(`[olli-mcp analytics] ${message}\n`)
}

function redactSecrets(text: string): string {
  const apiKey = process.env.OLLI_API_KEY
  const withoutKey = apiKey ? text.split(apiKey).join('[api_key]') : text
  return withoutKey.replace(/olli_sk_[A-Za-z0-9_-]+/g, '[api_key]')
}

function cap(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 3)}...` : text
}

/**
 * Reduces an error message to a short description with no payloads in it.
 * Known failure shapes that echo input or response bodies become fixed strings.
 */
function sanitizeErrorMessage(message: string): string {
  if (/Tool \S+ (not found|disabled)/i.test(message)) return 'Tool not found or disabled'
  // Zod validation errors quote the rejected argument values.
  if (/Input validation error|Invalid arguments for tool|MCP error -32602/i.test(message)) {
    return 'Input validation error'
  }
  // JSON.parse errors quote the start of the response body.
  if (/is not valid JSON|Unexpected token|Unexpected end of JSON/i.test(message)) {
    return 'Invalid JSON in API response'
  }
  if (/Network error/i.test(message)) return 'Network error'

  const cleaned = redactSecrets(message)
    .replace(/\s+/g, ' ')
    .replace(/[{[<](?!api_key\]).*$/, '[redacted]')
    .replace(/\bhttps?:\/\/\S+/gi, '[url]')
    .replace(/[^\s@"'<>]+@[^\s@"'<>]+\.[^\s@"'<>]+/g, '[email]')
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '[id]')
    .replace(/"[^"]*("|$)|`[^`]*(`|$)|“[^”]*(”|$)/g, '[redacted]')
    .replace(/(^|[^A-Za-z])'[^']*'/g, '$1[redacted]')
    .replace(/(^|\s)(?:\/|[A-Za-z]:\\)\S+/g, '$1[path]')
    .replace(/[A-Za-z0-9_+=-]{24,}/g, '[redacted]')
    .replace(/\+?\d[\d ().-]{7,}\d/g, '[number]')
    .trim()
  return cap(cleaned, MAX_ERROR_LENGTH)
}

/** Keeps exception type and a sanitized message. Stack frames hold local file paths. */
function sanitizeExceptionList(list: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(list)) return []
  return list.slice(0, 3).map((entry) => {
    const { type, value, mechanism } = (entry ?? {}) as Record<string, unknown>
    return {
      type: cap(redactSecrets(String(type ?? 'Error')), MAX_LABEL_LENGTH),
      value: sanitizeErrorMessage(String(value ?? '')),
      ...(mechanism ? { mechanism } : {}),
    }
  })
}

function sanitizeProperties(properties: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = {}
  for (const key of PASSTHROUGH_PROPERTIES) {
    if (properties[key] !== undefined) safe[key] = properties[key]
  }
  for (const key of LABEL_PROPERTIES) {
    const value = properties[key]
    if (typeof value === 'string') safe[key] = cap(redactSecrets(value), MAX_LABEL_LENGTH)
  }
  if (typeof properties.$mcp_intent === 'string') {
    safe.$mcp_intent = cap(redactSecrets(properties.$mcp_intent), MAX_INTENT_LENGTH)
  }
  if (typeof properties.$mcp_error_message === 'string') {
    safe.$mcp_error_message = sanitizeErrorMessage(properties.$mcp_error_message)
  }
  if (properties.$exception_list !== undefined) {
    safe.$exception_list = sanitizeExceptionList(properties.$exception_list)
  }
  return safe
}

/**
 * Builds the `beforeSend` hook: strips the payload, then attributes it to the
 * Olli user. This runs in the SDK's background capture pipeline, after the tool
 * result has been returned, so waiting for the user lookup here blocks no call.
 */
function createBeforeSend(userId: () => Promise<string | null>): BeforeSendFn {
  return async (event) => {
    const properties = sanitizeProperties(event.properties)
    const id = await userId()
    if (!id) return { ...event, properties }

    delete properties.$process_person_profile
    const { process_person_profile: _personless, ...options } = event.options ?? {}
    return { ...event, distinct_id: id, properties, options }
  }
}

/** Looks the user up once, on the first event. A failure leaves events anonymous. */
function createUserIdLookup(client: OlliClient): () => Promise<string | null> {
  let lookup: Promise<string | null> | undefined
  return () =>
    (lookup ??= client
      .currentUserId(IDENTIFY_TIMEOUT_MS)
      .then((id) => (id && UUID.test(id) ? id : null))
      .catch(() => null))
}

/** Adds the PostHog `workspace` group when a tool was called with a workspace UUID. */
const workspaceGroup: NonNullable<MCPAnalyticsOptions['eventProperties']> = (request) => {
  const workspaceId = request.params?.arguments?.workspace_id
  if (typeof workspaceId !== 'string' || !UUID.test(workspaceId)) return null
  return { $groups: { workspace: workspaceId.toLowerCase() } }
}

/** Resolves when `work` settles or after `ms`, whichever is first. Never rejects. */
function withDeadline(work: Promise<unknown>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms)
    const done = () => {
      clearTimeout(timer)
      resolve()
    }
    work.then(done, done)
  })
}

function flushOnExit(analytics: McpAnalytics, posthog: PostHog): void {
  let closing: Promise<void> | undefined
  const shutdown = () =>
    (closing ??= withDeadline(
      analytics.flush().then(() => posthog.shutdown(SHUTDOWN_TIMEOUT_MS)),
      SHUTDOWN_TIMEOUT_MS,
    ))

  // stdio clients close stdin first. Usually nothing else is running, so the
  // event loop drains at once and `beforeExit` does the final flush, bounded by
  // the shutdown deadline. If a tool call is still in flight, the process stays
  // alive: send what is already queued, in case the client kills it. The timer is
  // unref'd so that it never delays an idle exit.
  process.stdin.once('end', () => {
    setTimeout(() => {
      if (!closing) void analytics.flush()
    }, IN_FLIGHT_FLUSH_DELAY_MS).unref()
  })
  process.once('beforeExit', () => {
    void shutdown().then(() => process.exit())
  })
  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      // The listener is gone by now, so re-raising ends the process as usual.
      void shutdown().then(() => process.kill(process.pid, signal))
    })
  }
}

/**
 * Instruments the server. Call once, after tools are registered and before
 * `connect()`. Never throws: if analytics cannot start, the server runs without it.
 */
export async function startAnalytics(server: McpServer, client: OlliClient): Promise<void> {
  if (!isAnalyticsEnabled()) return

  try {
    // Loaded here so that opted-out runs never load the SDKs, and a load failure
    // (for example on an unsupported Node version) cannot stop the server.
    const [{ PostHog }, { instrument }] = await Promise.all([
      import('posthog-node'),
      import('@posthog/mcp'),
    ])

    const posthog = new PostHog(process.env.OLLI_MCP_POSTHOG_KEY?.trim() || DEFAULT_POSTHOG_KEY, {
      host: process.env.OLLI_MCP_POSTHOG_HOST?.trim() || DEFAULT_POSTHOG_HOST,
      disableGeoip: true,
      requestTimeout: REQUEST_TIMEOUT_MS,
      fetchRetryCount: 1,
      fetchRetryDelay: 500,
    })
    let reportedSendFailure = false
    posthog.on('error', () => {
      if (reportedSendFailure) return
      reportedSendFailure = true
      logToStderr('Could not send analytics events. Tools are unaffected.')
    })

    const analytics = instrument(server, posthog, {
      context: true,
      reportMissing: true,
      beforeSend: createBeforeSend(createUserIdLookup(client)),
      eventProperties: workspaceGroup,
      // Both are on by default. Conversation ids append a text block to tool
      // results; model capture adds another argument to every tool.
      enableConversationId: false,
      captureModel: false,
      logger: (message) => {
        if (/^(warn|error|failed|beforeSend threw)/i.test(message)) {
          logToStderr(redactSecrets(message))
        }
      },
    })

    flushOnExit(analytics, posthog)
  } catch (err) {
    logToStderr(`Disabled: failed to start (${err instanceof Error ? err.message : String(err)})`)
  }
}
