/**
 * Renders the listing images into integrations/assets: the icon from the
 * logo, and screenshots of the account picker with sample accounts.
 *
 * Needs Playwright, which is not a dependency of this package:
 *   NODE_PATH=$(npm root -g) node integrations/render-assets.mjs
 * The images are committed, so this only runs when the logo or widget changes.
 */
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const assets = join(here, 'assets')
const { chromium } = createRequire(import.meta.url)('playwright')

const logo = readFileSync(join(assets, 'logo.svg'), 'utf8')
const widget = readFileSync(join(here, '..', 'src', 'widgets', 'choose-accounts.html'), 'utf8')

const SAMPLE = {
  workspace_id: 'acme',
  accounts: [
    { id: '1', platform: 'linkedin', name: 'Acme', handle: 'acme', account_type: 'organization' },
    { id: '2', platform: 'linkedin', name: 'Jordan Lee', handle: 'jordan-lee', account_type: 'person' },
    { id: '3', platform: 'twitter', name: 'Acme', handle: '@acme', account_type: 'page' },
    { id: '4', platform: 'instagram', name: 'Acme', handle: '@acme.hq', account_type: 'page', needs_reconnect: true },
  ],
}

// Plays the assistant's side of the MCP Apps handshake, so the real widget renders.
const host = (width) => `<!doctype html><html><body style="margin:0;background:#fff">
<iframe id="app" style="border:0;width:${width}px;height:200px;display:block"></iframe>
<script>
  const frame = document.getElementById('app')
  addEventListener('message', (event) => {
    const m = event.data
    if (!m || m.jsonrpc !== '2.0') return
    if (m.method === 'ui/initialize') {
      frame.contentWindow.postMessage({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2026-01-26', hostInfo: { name: 'render', version: '1' }, hostCapabilities: {}, hostContext: {} } }, '*')
    } else if (m.method === 'ui/notifications/initialized') {
      frame.contentWindow.postMessage({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: { structuredContent: ${JSON.stringify(SAMPLE)} } }, '*')
    } else if (m.method === 'ui/notifications/size-changed') {
      frame.style.height = m.params.height + 'px'
      document.title = 'ready'
    }
  })
  frame.srcdoc = ${JSON.stringify(widget).replace(/<\//g, '<\\/')}
</script></body></html>`

const browser = await chromium.launch()

for (const size of [512, 256, 64]) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 })
  await page.setContent(
    `<body style="margin:0">${logo.replace(/width="340" height="340"/, `width="${size}" height="${size}"`)}</body>`,
  )
  await page.screenshot({ path: join(assets, `icon-${size}.png`), omitBackground: true })
  await page.close()
}

// ChatGPT asks for 706 px wide; Claude for at least 1000 px.
for (const [name, width, scale] of [['screenshot-account-picker-706.png', 706, 1], ['screenshot-account-picker-1200.png', 600, 2]]) {
  const page = await browser.newPage({ viewport: { width, height: 500 }, deviceScaleFactor: scale, colorScheme: 'light' })
  await page.setContent(host(width))
  await page.waitForFunction(() => document.title === 'ready')
  await page.frameLocator('#app').locator('input').first().check()
  await page.frameLocator('#app').locator('input').nth(1).check()
  await page.waitForTimeout(100)
  await page.locator('#app').screenshot({ path: join(assets, name) })
  await page.close()
}

await browser.close()
