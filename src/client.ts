import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js'

/** How a client signs its requests. */
export interface OlliClientOptions {
  /**
   * The OAuth access token of the person the hosted server is acting for. When
   * it is absent, the client uses the OLLI_API_KEY of the person running the
   * server on their own computer.
   */
  accessToken?: string
  baseUrl?: string
}

export class OlliClient {
  private readonly baseUrl: string
  private readonly credentials: Record<string, string>

  constructor(options: OlliClientOptions = {}) {
    if (options.accessToken) {
      this.credentials = { Authorization: `Bearer ${options.accessToken}` }
    } else {
      const key = process.env.OLLI_API_KEY
      if (!key) {
        console.error('Error: OLLI_API_KEY environment variable is required')
        process.exit(1)
      }
      this.credentials = { 'X-API-Key': key }
    }
    this.baseUrl = (options.baseUrl ?? process.env.OLLI_BASE_URL ?? 'https://api.ollisocial.com/v1').replace(/\/$/, '')
  }

  private async request<T>(
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<T> {
    const url = `${this.baseUrl}${path}`
    // fetch writes the multipart Content-Type itself, with the boundary.
    const form = body instanceof FormData
    let response: Response
    try {
      response = await fetch(url, {
        method,
        headers: {
          ...(form ? {} : { 'Content-Type': 'application/json' }),
          ...this.credentials,
        },
        body: form ? body : body !== undefined ? JSON.stringify(body) : undefined,
        signal,
      })
    } catch (err) {
      throw new McpError(
        ErrorCode.InternalError,
        `Network error: ${err instanceof Error ? err.message : String(err)}`,
      )
    }

    if (!response.ok) {
      let failure: ApiFailure = { message: `HTTP ${response.status}` }
      try {
        failure = apiFailure(await response.json(), response.status)
      } catch {
        // ignore parse errors
      }
      // `status` is read by analytics to break failures down by HTTP status.
      throw Object.assign(new McpError(ErrorCode.InternalError, failure.message), {
        status: response.status,
        code: failure.code,
      })
    }

    if (response.status === 204) return undefined as T
    return response.json() as Promise<T>
  }

  /** Id of the user who owns the API key. Used only to attribute analytics events. */
  async currentUserId(timeoutMs: number): Promise<string | null> {
    const profile = await this.request<{ data?: { id?: unknown } }>(
      'GET',
      '/profile',
      undefined,
      AbortSignal.timeout(timeoutMs),
    )
    return typeof profile?.data?.id === 'string' ? profile.data.id : null
  }

  get<T>(path: string) { return this.request<T>('GET', path) }
  post<T>(path: string, body: unknown) { return this.request<T>('POST', path, body) }
  patch<T>(path: string, body: unknown) { return this.request<T>('PATCH', path, body) }
  postForm<T>(path: string, form: FormData) { return this.request<T>('POST', path, form) }
  patchForm<T>(path: string, form: FormData) { return this.request<T>('PATCH', path, form) }
  delete<T = void>(path: string) { return this.request<T>('DELETE', path) }
}

export interface ApiFailure {
  message: string
  code?: string
}

const text = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined)

/** Field errors as one line: an array of strings, or { field: [messages] }. */
function detailText(details: unknown): string | undefined {
  if (Array.isArray(details)) return details.map(String).join(' ') || undefined
  if (!details || typeof details !== 'object') return text(details)
  const lines = Object.entries(details as Record<string, unknown>).map(([field, messages]) => {
    const said = Array.isArray(messages) ? messages.map(String).join(', ') : String(messages)
    return field === 'base' ? said : `${field} ${said}`
  })
  return lines.join('; ') || undefined
}

/**
 * The message of an Olli API error body, passed on as the API wrote it, so an
 * assistant can repeat it. The API answers in three shapes:
 *   { error: { code, message, details } }            most errors
 *   { error: "...", code, upgrade_url }              not on the workspace's plan
 *   { errors: [...] } or { message: "..." }          a few older endpoints
 * A plan refusal also says where to upgrade.
 */
export function apiFailure(body: unknown, status: number): ApiFailure {
  const json = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const error = json.error
  let message: string | undefined
  let code = text(json.code)
  let details: string | undefined

  if (error && typeof error === 'object' && !Array.isArray(error)) {
    const nested = error as Record<string, unknown>
    message = text(nested.message)
    code = text(nested.code) ?? code
    details = detailText(nested.details)
  } else {
    message = text(error)
  }
  if (!message && Array.isArray(json.errors)) {
    message = json.errors
      .map((item) =>
        item && typeof item === 'object'
          ? text((item as Record<string, unknown>).detail) ?? text((item as Record<string, unknown>).message) ??
            text((item as Record<string, unknown>).title)
          : text(item),
      )
      .filter(Boolean)
      .join(' ') || undefined
  }
  message ??= text(json.message) ?? `HTTP ${status}`
  if (details && !message.includes(details)) message = `${message}: ${details}`

  const upgradeUrl = text(json.upgrade_url)
  if (upgradeUrl || code === 'feature_not_available') {
    message = `${message} (Not on this workspace's plan. An admin can upgrade in the Olli app at ${upgradeUrl ?? '/billing'}.)`
  }
  return { message, code }
}
