/**
 * Pins where requests go when OLLI_BASE_URL is unset. Every request carries the
 * user's API key, so a wrong default sends that key to someone else. fetch is
 * stubbed out, so nothing leaves the process.
 */

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { OlliClient } from '../src/client.js'

test('without OLLI_BASE_URL, requests go to the Olli Social API', async (t) => {
  const urls: string[] = []
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    urls.push(url)
    return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } })
  })
  process.env.OLLI_API_KEY = 'test-key'
  delete process.env.OLLI_BASE_URL

  await new OlliClient().get('/profile')

  assert.deepEqual(urls, ['https://api.ollisocial.com/v1/profile'])
})

test('API errors pass on the message the API wrote', async (t) => {
  const bodies: [number, unknown, string][] = [
    [422, { error: { code: 'VALIDATION_ERROR', message: 'Validation failed', details: { name: ["can't be blank"] } } },
      "Validation failed: name can't be blank"],
    [422, { error: { code: 'INVALID', message: 'Could not post', details: ['YouTube needs a video'] } },
      'Could not post: YouTube needs a video'],
    [403, { error: 'Posting to X requires a Team plan.', code: 'feature_not_available', upgrade_url: '/billing' },
      "Posting to X requires a Team plan. (Not on this workspace's plan. An admin can upgrade in the Olli app at /billing.)"],
    [400, { errors: [{ detail: 'Bad cursor' }, 'Try again'] }, 'Bad cursor Try again'],
    [500, 'not json', 'HTTP 500'],
  ]
  process.env.OLLI_API_KEY = 'test-key'
  process.env.OLLI_BASE_URL = 'http://olli.invalid/v1'

  for (const [status, body, expected] of bodies) {
    t.mock.method(globalThis, 'fetch', async () =>
      new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }),
    )
    await assert.rejects(new OlliClient().get('/profile'), (err: Error & { status?: number }) => {
      assert.equal(err.message.replace(/^MCP error -?\d+: /, ''), expected)
      assert.equal(err.status, status)
      return true
    })
    t.mock.restoreAll()
  }
})
