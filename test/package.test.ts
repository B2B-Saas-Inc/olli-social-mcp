import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// `npx @b2b-saas-inc/olli-mcp-server` is how every setup guide starts the
// server. With more than one command in the package, npx only knows which to
// run if one is named after the package.
test('npx can tell which command to run', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const unscoped = manifest.name.split('/').pop()

  assert.equal(manifest.bin[unscoped], './dist/index.js')
})
