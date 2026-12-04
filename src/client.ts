import { McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js'

export class OlliClient {
  private readonly baseUrl: string
  private readonly apiKey: string

  constructor() {
    const key = process.env.OLLI_API_KEY
    if (!key) {
      console.error('Error: OLLI_API_KEY environment variable is required')
      process.exit(1)
    }
    this.apiKey = key
    this.baseUrl = (process.env.OLLI_BASE_URL ?? 'https://api.ollisocial.com/v1').replace(/\/$/, '')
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
          'X-API-Key': this.apiKey,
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
      let message = `HTTP ${response.status}`
      try {
        const json = (await response.json()) as { error?: { message?: string } }
        if (json.error?.message) message = json.error.message
      } catch {
        // ignore parse errors
      }
      // `status` is read by analytics to break failures down by HTTP status.
      throw Object.assign(new McpError(ErrorCode.InternalError, message), { status: response.status })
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
  patchForm<T>(path: string, form: FormData) { return this.request<T>('PATCH', path, form) }
  delete<T = void>(path: string) { return this.request<T>('DELETE', path) }
}
