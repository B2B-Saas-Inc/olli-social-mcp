/**
 * Checks what the Comment to DM tools send and how they are annotated. Roles,
 * the module gate and the sends are the API's. Fetch is stubbed, so nothing
 * leaves the process.
 */

import assert from 'node:assert/strict'
import { test, type TestContext } from 'node:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { OlliClient } from '../src/client.js'
import { registerCommentCampaignTools } from '../src/tools/comment_campaigns.js'

interface Sent {
  method: string
  path: string
  body: unknown
}

async function connect(t: TestContext) {
  const requests: Sent[] = []
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const parsed = new URL(url)
    requests.push({
      method: init.method ?? 'GET',
      path: parsed.pathname + parsed.search,
      body: typeof init.body === 'string' ? JSON.parse(init.body) : undefined,
    })
    if (init.method === 'DELETE') return new Response(null, { status: 204 })
    if (parsed.pathname.endsWith('/not-ready/enable')) {
      const problems = ['Add at least one keyword.', 'Olli is not yet approved by Meta to send messages for Acme.']
      return Response.json({ error: { code: 'CAMPAIGN_NOT_READY', message: problems[0], details: problems } }, { status: 422 })
    }
    if (parsed.pathname.endsWith('/member/disable')) {
      return Response.json({ error: { code: 'FORBIDDEN', message: 'You are not allowed to do that.' } }, { status: 403 })
    }
    return Response.json({})
  })
  process.env.OLLI_API_KEY = 'test-key'
  process.env.OLLI_BASE_URL = 'http://olli.invalid/v1'

  const server = new McpServer({ name: 'olli-comment-campaign-check', version: '0' })
  registerCommentCampaignTools(server, new OlliClient())
  const mcp = new Client({ name: 'olli-comment-campaign-check', version: '0' })
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair()
  await Promise.all([server.connect(serverSide), mcp.connect(clientSide)])
  t.after(() => mcp.close())
  return { mcp, requests, call: (name: string, args: Record<string, unknown>) => mcp.callTool({ name, arguments: args }) }
}

test('the Comment to DM tools reach the API, with the campaign nested', async (t) => {
  const { call, requests } = await connect(t)
  const base = '/v1/workspaces/acme/comment_campaigns'
  const campaign = {
    name: 'Guide',
    social_account_id: 'a1',
    post_external_id: '17900',
    post_title: 'Our guide',
    post_url: 'https://example.com/p/1',
    keywords: ['guide'],
    match_mode: 'contains',
    asks: ['like', 'follow'],
    wait_for_reply: true,
    opening_message: 'Reply and it is yours.',
    follow_message: 'Follow us, then reply.',
    message: 'Here it is.',
    link_url: 'https://example.com/guide',
    public_reply: '{Sent|Just sent it}!',
  }
  await call('list_comment_campaigns', { workspace_id: 'acme' })
  await call('get_comment_campaign', { workspace_id: 'acme', campaign_id: 'u1' })
  await call('create_comment_campaign', { workspace_id: 'acme', ...campaign })
  // An update sends only what was given; an empty post covers every post.
  await call('update_comment_campaign', { workspace_id: 'acme', campaign_id: 'u1', post_external_id: '', wait_for_reply: false })
  await call('enable_comment_campaign', { workspace_id: 'acme', campaign_id: 'u1' })
  await call('disable_comment_campaign', { workspace_id: 'acme', campaign_id: 'u1' })
  await call('list_comment_campaign_contacts', { workspace_id: 'acme', campaign_id: 'u1' })
  await call('list_comment_campaign_contacts', { workspace_id: 'acme', campaign_id: 'u1', page: 2, per_page: 10 })
  await call('list_comment_campaign_posts', { workspace_id: 'acme', social_account_id: 'a1' })
  await call('delete_comment_campaign', { workspace_id: 'acme', campaign_id: 'u1' })

  assert.deepEqual(requests, [
    { method: 'GET', path: base, body: undefined },
    { method: 'GET', path: `${base}/u1`, body: undefined },
    { method: 'POST', path: base, body: { comment_campaign: campaign } },
    { method: 'PATCH', path: `${base}/u1`, body: { comment_campaign: { post_external_id: '', wait_for_reply: false } } },
    { method: 'POST', path: `${base}/u1/enable`, body: {} },
    { method: 'POST', path: `${base}/u1/disable`, body: {} },
    { method: 'GET', path: `${base}/u1/contacts`, body: undefined },
    { method: 'GET', path: `${base}/u1/contacts?page=2&per_page=10`, body: undefined },
    { method: 'GET', path: `${base}/posts?social_account_id=a1`, body: undefined },
    { method: 'DELETE', path: `${base}/u1`, body: undefined },
  ])
})

test("refusals reach the caller as errors, with every problem in the API's words", async (t) => {
  const { call } = await connect(t)
  const text = (result: Awaited<ReturnType<typeof call>>) => (result.content as { text: string }[])[0].text

  const notReady = await call('enable_comment_campaign', { workspace_id: 'acme', campaign_id: 'not-ready' })
  assert.ok(notReady.isError)
  assert.match(text(notReady), /Add at least one keyword/)
  assert.match(text(notReady), /not yet approved by Meta/)

  const member = await call('disable_comment_campaign', { workspace_id: 'acme', campaign_id: 'member' })
  assert.ok(member.isError)
  assert.match(text(member), /not allowed/)
})

test('reads are read-only, sending asks first, and delete is destructive', async (t) => {
  const { mcp } = await connect(t)
  const { tools } = await mcp.listTools()
  const names = (hint: 'readOnlyHint' | 'destructiveHint' | 'openWorldHint') =>
    tools.filter((tool) => tool.annotations?.[hint]).map((tool) => tool.name).sort()

  assert.deepEqual(names('readOnlyHint'), [
    'get_comment_campaign',
    'list_comment_campaign_contacts',
    'list_comment_campaign_posts',
    'list_comment_campaigns',
  ])
  assert.deepEqual(names('destructiveHint'), ['delete_comment_campaign', 'enable_comment_campaign', 'update_comment_campaign'])
  assert.deepEqual(names('openWorldHint'), ['enable_comment_campaign', 'list_comment_campaign_posts', 'update_comment_campaign'])
})
