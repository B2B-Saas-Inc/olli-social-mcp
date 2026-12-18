/**
 * The hosted Olli MCP server: Streamable HTTP at /mcp, for assistants that
 * connect to a URL (Claude connectors, ChatGPT, Claude Code with --transport
 * http). Each request carries the OAuth access token of the person it acts
 * for, issued by the Olli API (the authorization server), and the token is
 * passed on to the API as it is. Nothing is kept between requests.
 */

import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { OlliClient } from './client.js'
import { buildServer, SERVER_VERSION } from './server.js'

/** JSON-RPC bodies are small; a tool call's arguments are capped at 10,000 elements. */
const MAX_BODY_BYTES = 2 * 1024 * 1024
/** How long a token that the API accepted is trusted without asking again. */
const TOKEN_CACHE_MS = 60_000
const TOKEN_CACHE_SIZE = 5_000
const TOKEN_CHECK_TIMEOUT_MS = 8_000

export interface HostedConfig {
  /** Where this server is reached, without a trailing slash, e.g. https://mcp.ollisocial.com */
  publicUrl: string
  /** The Olli API, e.g. https://api.ollisocial.com/v1 */
  apiUrl: string
  /** The OAuth issuer; the API's origin unless set. */
  authServer: string
  /** The token OpenAI gives to prove the domain is ours, if any. */
  openaiChallenge?: string
}

export function configFromEnv(env: NodeJS.ProcessEnv = process.env): HostedConfig {
  const apiUrl = (env.OLLI_BASE_URL ?? 'https://api.ollisocial.com/v1').replace(/\/$/, '')
  return {
    publicUrl: (env.OLLI_MCP_PUBLIC_URL ?? 'https://mcp.ollisocial.com').replace(/\/$/, ''),
    apiUrl,
    authServer: (env.OLLI_AUTH_SERVER ?? new URL(apiUrl).origin).replace(/\/$/, ''),
    openaiChallenge: env.OPENAI_APPS_CHALLENGE?.trim() || undefined,
  }
}

type TokenCheck = 'valid' | 'invalid' | 'unavailable'

/** Asks the API whether it accepts a token, remembering a yes for a minute. */
export function createTokenChecker(apiUrl: string) {
  const accepted = new Map<string, number>()
  return async (token: string): Promise<TokenCheck> => {
    const key = createHash('sha256').update(token).digest('hex')
    const until = accepted.get(key)
    if (until && until > Date.now()) return 'valid'
    accepted.delete(key)

    let response: Response
    try {
      response = await fetch(`${apiUrl}/profile`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(TOKEN_CHECK_TIMEOUT_MS),
      })
    } catch {
      return 'unavailable'
    }
    if (response.status === 401) return 'invalid'
    if (!response.ok) return 'unavailable'

    if (accepted.size >= TOKEN_CACHE_SIZE) accepted.clear()
    accepted.set(key, Date.now() + TOKEN_CACHE_MS)
    return 'valid'
  }
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body)
  res.writeHead(status, {
    'Content-Type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  })
  res.end(text)
}

const rpcError = (message: string) => ({ jsonrpc: '2.0', error: { code: -32000, message }, id: null })

function bearerToken(req: IncomingMessage): string | undefined {
  const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? '')
  return match?.[1]
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY_BYTES) throw Object.assign(new Error('Request body too large'), { status: 413 })
    chunks.push(chunk as Buffer)
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf-8'))
  } catch {
    throw Object.assign(new Error('Request body is not JSON'), { status: 400 })
  }
}

export function createHostedServer(config: HostedConfig) {
  const resource = `${config.publicUrl}/mcp`
  const metadataUrl = `${config.publicUrl}/.well-known/oauth-protected-resource`
  const checkToken = createTokenChecker(config.apiUrl)

  // RFC 9728: tells a client which server to sign in with. `error` is set when
  // a token was sent and refused, so the client refreshes instead of retrying.
  const challenge = (error?: string) =>
    `Bearer resource_metadata="${metadataUrl}"${error ? `, error="invalid_token", error_description="${error}"` : ''}`

  const protectedResource = {
    resource,
    authorization_servers: [config.authServer],
    bearer_methods_supported: ['header'],
    scopes_supported: ['olli'],
    resource_name: 'Olli Social',
    resource_documentation: 'https://ollisocial.com/docs',
  }

  async function handleMcp(req: IncomingMessage, res: ServerResponse) {
    if (req.method !== 'POST') {
      // No sessions and no server-initiated messages, so there is no stream to open or end.
      return send(res, 405, rpcError('Method not allowed. Send JSON-RPC requests with POST.'), { Allow: 'POST' })
    }

    const token = bearerToken(req)
    if (!token) return send(res, 401, rpcError('Sign in to Olli Social to continue.'), { 'WWW-Authenticate': challenge() })
    const check = await checkToken(token)
    if (check === 'invalid') {
      return send(res, 401, rpcError('Your Olli Social sign-in has expired. Sign in again.'), {
        'WWW-Authenticate': challenge('The access token is expired or revoked'),
      })
    }
    if (check === 'unavailable') return send(res, 503, rpcError('Olli Social is not reachable right now. Try again shortly.'))

    const body = await readJson(req)
    const server = buildServer(new OlliClient({ accessToken: token, baseUrl: config.apiUrl }), { hosted: true })
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined })
    res.on('close', () => {
      void transport.close()
      void server.close()
    })
    await server.connect(transport)
    await transport.handleRequest(req, res, body)
  }

  return createServer((req, res) => {
    const { pathname } = new URL(req.url ?? '/', 'http://localhost')

    // Bearer tokens, not cookies, authorize requests, so any origin may call:
    // browser-based MCP clients need this, and it exposes nothing a token does not.
    res.setHeader('Access-Control-Allow-Origin', '*')
    res.setHeader('Access-Control-Expose-Headers', 'WWW-Authenticate, Mcp-Session-Id')
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Authorization, Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id',
        'Access-Control-Max-Age': '86400',
      })
      return res.end()
    }

    if (pathname === '/mcp') {
      handleMcp(req, res).catch((err: { status?: number; message?: string }) => {
        if (res.headersSent) return res.end()
        const status = err.status ?? 500
        if (status === 500) console.error('MCP request failed:', err.message)
        send(res, status, rpcError(status === 500 ? 'Internal server error' : (err.message ?? 'Bad request')))
      })
      return
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 404, { error: 'not_found' })

    switch (pathname) {
      case '/.well-known/oauth-protected-resource':
      case '/.well-known/oauth-protected-resource/mcp':
        return send(res, 200, protectedResource, { 'Cache-Control': 'public, max-age=3600' })
      case '/.well-known/oauth-authorization-server':
      case '/.well-known/oauth-authorization-server/mcp':
        // Clients that predate protected-resource metadata look for the
        // authorization server on the MCP host.
        res.writeHead(302, { Location: `${config.authServer}/.well-known/oauth-authorization-server` })
        return res.end()
      case '/.well-known/openai-apps-challenge':
        return config.openaiChallenge ? send(res, 200, config.openaiChallenge) : send(res, 404, { error: 'not_found' })
      case '/health':
        return send(res, 200, { status: 'ok', version: SERVER_VERSION })
      case '/':
        return send(res, 200, `Olli Social MCP server. Connect an MCP client to ${resource}\n`)
      default:
        return send(res, 404, { error: 'not_found' })
    }
  })
}
