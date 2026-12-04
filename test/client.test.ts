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
