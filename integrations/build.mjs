/**
 * Builds the gallery packages from the server's own command and tool lists:
 *
 *   integrations/claude/olli-social/    Claude plugin (the folder a marketplace points at)
 *   integrations/chatgpt/olli-social/   ChatGPT plugin
 *   integrations/dist/*.zip             the same two, zipped for upload
 *   integrations/LISTING.md             the text each submission form asks for
 *   .claude-plugin/marketplace.json     lets `claude plugin marketplace add` use this repository
 *
 * Run with `npm run package`. The output is committed, because Claude's
 * directory reads the plugin straight from this repository.
 */
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { OlliClient } from '../src/client.ts'
import { COMMANDS } from '../src/prompts.ts'
import { buildServer } from '../src/server.ts'
import { LISTING } from './listing.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const { urls } = LISTING

function write(path, content) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content, null, 2) + '\n')
}

function fresh(dir) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  return dir
}

// ChatGPT's limits, checked here so a change to the listing cannot quietly break a submission.
function check(condition, message) {
  if (!condition) throw new Error(`listing: ${message}`)
}
check(LISTING.name.length <= 30, 'name is over 30 characters')
check(LISTING.tagline.length <= 30, 'tagline is over 30 characters')
check(LISTING.oneLiner.length <= 200, 'one-liner is over 200 characters')
check(LISTING.description.length <= 2000, 'description is over 2000 characters')
// ChatGPT rejects a category outside its list, and a description that mentions plans or prices.
const CHATGPT_CATEGORIES = ['Productivity', 'Creativity', 'Developer Tools', 'Business & Operations', 'Data & Analytics', 'Communication', 'Education & Research', 'Security', 'Finance', 'Healthcare', 'Travel', 'Entertainment', 'Other']
check(CHATGPT_CATEGORIES.includes(LISTING.chatgptCategory), 'chatgptCategory is not one ChatGPT accepts')
check(!/\b(plan|pricing|price|subscription|free trial|discount)\b/i.test(`${LISTING.tagline} ${LISTING.description}`.replace(/\bplan (and|a|your|the)\b/gi, '')), 'the description mentions plans or pricing')
check(LISTING.starterPrompts.length <= 3, 'more than three starter prompts')
check(LISTING.starterPrompts.every((p) => p.length <= 128), 'a starter prompt is over 128 characters')
// OpenAI's first review of an MCP plugin takes exactly five positive and three negative cases.
check(LISTING.testCases.length === 5 && LISTING.negativeTestCases.length === 3, 'need exactly 5 positive and 3 negative test cases')

/** The hosted server's tools, as a reviewer will see them. */
function hostedTools() {
  const server = buildServer(new OlliClient({ accessToken: 'unused' }), { hosted: true })
  return Object.entries(server._registeredTools)
    .map(([name, tool]) => ({ name, title: tool.title ?? tool.annotations?.title, annotations: tool.annotations }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

function justification({ readOnlyHint, destructiveHint, openWorldHint }) {
  if (readOnlyHint) return 'Only reads data from the signed-in user\'s Olli workspace.'
  const reach = openWorldHint
    ? 'It reaches outside Olli (a social network, an email invitation or a web address), so the assistant confirms first.'
    : 'It changes data inside the user\'s Olli workspace only.'
  return destructiveHint
    ? `Publishes, sends, or removes something that cannot be quietly undone. ${reach}`
    : `Creates or edits a record that the user can change back. ${reach}`
}

function skill(command, input) {
  return `---
name: ${command.name}
description: ${JSON.stringify(`${command.description} Use for Olli Social when the user asks for this.`)}
argument-hint: ${JSON.stringify(`[${command.argument.name}]`)}
---

# ${command.title}

${command.steps.replace('{input}', input)}
`
}

const LICENSE = `MIT License

Copyright (c) ${new Date().getFullYear()} ${LISTING.developer}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`

function readme(assistant, invoke, install = '') {
  const commands = COMMANDS.map((c) => `| ${invoke(c)} | ${c.description} |`).join('\n')
  return `# ${LISTING.name} for ${assistant}

${LISTING.oneLiner}

${LISTING.description}
${assistant === 'Claude' ? `\n${LISTING.requirements}\n` : ''}${install}
## What it can do in your name

The plugin's server acts as you, with your role in each workspace, and can do no more than you can in Olli. Its tools can:

${LISTING.actions.map(([verb, what]) => `- **${verb}.** ${what}`).join('\n')}

Tools that publish, send, delete or change access are marked as such, so your assistant asks you before it runs them. ${LISTING.never}

## Commands

| Command | What it does |
| --- | --- |
${commands}

You can also just ask in your own words; the commands are shortcuts.

## Connecting

The plugin connects to Olli's hosted MCP server at \`${urls.mcp}\`. The first time you use it, ${assistant} sends you to Olli to sign in and approve access. There is no key to copy. Disconnect at any time in Olli under "Connect with an agent".

## Help

- Documentation: ${urls.docs}
- Support: ${urls.supportEmail}
- Privacy: ${urls.privacy}
- Terms: ${urls.terms}
`
}

// ---------------------------------------------------------------- Claude

const claude = fresh(join(here, 'claude', LISTING.slug))

write(join(claude, '.claude-plugin', 'plugin.json'), {
  name: LISTING.slug,
  displayName: LISTING.name,
  version: LISTING.version,
  description: LISTING.oneLiner,
  author: { name: LISTING.developer, email: urls.supportEmail, url: urls.website },
  homepage: urls.website,
  repository: urls.repository,
  license: LISTING.license,
  keywords: LISTING.keywords,
  icon: './assets/icon.png',
  documentationUrl: urls.docs,
  supportUrl: urls.support,
  privacyPolicyUrl: urls.privacy,
  termsOfServiceUrl: urls.terms,
})
write(join(claude, '.mcp.json'), { mcpServers: { olli: { type: 'http', url: urls.mcp } } })
for (const command of COMMANDS) write(join(claude, 'skills', command.name, 'SKILL.md'), skill(command, '$ARGUMENTS'))
cpSync(join(here, 'assets', 'icon-512.png'), join(claude, 'assets', 'icon.png'))
write(
  join(claude, 'README.md'),
  readme(
    'Claude',
    (c) => `\`/${LISTING.slug}:${c.name}\``,
    `
## Install

In Claude Code:

\`\`\`
/plugin install ${LISTING.slug} --marketplace ${urls.repository.replace('https://github.com/', '')}
\`\`\`
`,
  ),
)
write(join(claude, 'LICENSE'), LICENSE)

write(join(root, '.claude-plugin', 'marketplace.json'), {
  name: LISTING.slug,
  description: LISTING.oneLiner,
  owner: { name: LISTING.developer, email: urls.supportEmail },
  plugins: [
    {
      name: LISTING.slug,
      source: `./integrations/claude/${LISTING.slug}`,
      description: LISTING.oneLiner,
      version: LISTING.version,
    },
  ],
})

// --------------------------------------------------------------- ChatGPT

const chatgpt = fresh(join(here, 'chatgpt', LISTING.slug))
const tools = hostedTools()

write(join(chatgpt, '.codex-plugin', 'plugin.json'), {
  name: LISTING.slug,
  version: LISTING.version,
  description: LISTING.oneLiner,
  author: { name: LISTING.developer, email: urls.supportEmail, url: urls.website },
  homepage: urls.website,
  repository: urls.repository,
  license: LISTING.license,
  keywords: LISTING.keywords,
  skills: './skills/',
  mcpServers: './.mcp.json',
  interface: {
    displayName: LISTING.name,
    shortDescription: LISTING.tagline,
    longDescription: LISTING.description,
    developerName: LISTING.developer,
    category: LISTING.chatgptCategory,
    capabilities: ['Read', 'Write'],
    websiteURL: urls.website,
    supportURL: urls.supportPage,
    privacyPolicyURL: urls.privacy,
    termsOfServiceURL: urls.terms,
    defaultPrompt: LISTING.starterPrompts,
    brandColor: LISTING.brandColor,
    composerIcon: './assets/icon-64.png',
    logo: './assets/logo.png',
  },
  // OpenAI imports review cases from here. Reviewer sign-in details are entered in its dashboard;
  // the upload rejects a package that carries them.
  extensions: {
    'com.openai': {
      review: {
        test_cases: {
          positive: LISTING.testCases.map((c) => ({
            description: c.title,
            prompt: c.prompt,
            tools_triggered: c.tools.join(', '),
            expected_behavior: c.expected,
          })),
          negative: LISTING.negativeTestCases.map((c) => ({
            description: `${c.title}. ${c.expected}`,
            prompt: c.prompt,
          })),
        },
        commerce: false,
        commerce_description: 'This plugin does not sell products or process payments.',
      },
      publication: { release_notes: `First release (version ${LISTING.version}). ${LISTING.oneLiner}` },
    },
  },
})
write(join(chatgpt, '.mcp.json'), {
  mcpServers: {
    olli: {
      type: 'streamable-http',
      url: urls.mcp,
      // The server registers clients on request (RFC 7591); it has no client ID metadata documents.
      extensions: {
        'com.openai': {
          auth: {
            type: 'oauth',
            authorizationUrl: urls.authorize,
            tokenUrl: urls.token,
            registrationUrl: urls.register,
            client: { mode: 'dcr' },
          },
        },
      },
    },
  },
})
for (const command of COMMANDS) {
  write(join(chatgpt, 'skills', command.name, 'SKILL.md'), skill(command, 'see their message.').replace(/^argument-hint:.*\n/m, ''))
}
cpSync(join(here, 'assets', 'icon-512.png'), join(chatgpt, 'assets', 'logo.png'))
cpSync(join(here, 'assets', 'icon-64.png'), join(chatgpt, 'assets', 'icon-64.png'))
// Screenshots are uploaded in OpenAI's form; the manifest must not list them.
write(join(chatgpt, 'README.md'), readme('ChatGPT', (c) => c.title))
write(join(chatgpt, 'LICENSE'), LICENSE)
write(join(chatgpt, 'chatgpt-app-submission.json'), {
  app_info: {
    name: LISTING.name,
    short_description: LISTING.tagline,
    long_description: LISTING.description,
    developer_name: LISTING.developer,
    category: LISTING.chatgptCategory,
    mcp_server_url: urls.mcp,
    authentication: 'oauth',
    authorization_url: urls.authorize,
    token_url: urls.token,
    registration_url: urls.register,
    website_url: urls.website,
    support_url: urls.supportPage,
    privacy_policy_url: urls.privacy,
    terms_of_service_url: urls.terms,
    release_notes: `First release (version ${LISTING.version}). ${LISTING.oneLiner}`,
  },
  tools: tools.map((tool) => ({
    name: tool.name,
    title: tool.title,
    annotations: {
      readOnlyHint: tool.annotations.readOnlyHint,
      destructiveHint: tool.annotations.destructiveHint,
      openWorldHint: tool.annotations.openWorldHint,
    },
    justification: justification(tool.annotations),
  })),
  test_cases: LISTING.testCases,
  negative_test_cases: LISTING.negativeTestCases,
})

// ------------------------------------------------------------------ zips

const dist = fresh(join(here, 'dist'))
// -X leaves out file times and owners, so an unchanged package zips to the same bytes.
const zip = (dir, name) =>
  execFileSync('zip', ['-rqX', join(dist, name), '.', '-x', '.DS_Store'], { cwd: dir, stdio: 'inherit' })
zip(claude, `${LISTING.slug}-claude-plugin.zip`)
zip(chatgpt, `${LISTING.slug}-chatgpt-plugin.zip`)

// ---------------------------------------------------------------- listing

const cases = (list) => list.map((c, i) => `${i + 1}. **Prompt:** ${c.prompt}\n   **Expected:** ${c.expected}`).join('\n')
const counts = {
  read: tools.filter((t) => t.annotations.readOnlyHint).length,
  confirm: tools.filter((t) => t.annotations.destructiveHint).length,
}

write(
  join(here, 'LISTING.md'),
  `# Listing text

Generated by \`npm run package\` from \`integrations/listing.mjs\`. Edit that file, not this one.

| Field | Value |
| --- | --- |
| Name | ${LISTING.name} |
| Slug | \`${LISTING.slug}\` |
| Version | ${LISTING.version} |
| Developer | ${LISTING.developer} |
| Tagline (${LISTING.tagline.length} characters) | ${LISTING.tagline} |
| One-liner (${LISTING.oneLiner.length} characters) | ${LISTING.oneLiner} |
| Categories | ${LISTING.categories.join(', ')} |
| ChatGPT category | ${LISTING.chatgptCategory} |
| Requirements (Claude's Prerequisites field) | ${LISTING.requirements} |
| MCP server URL | \`${urls.mcp}\` |
| Authentication | OAuth 2.1 with PKCE; clients register themselves (dynamic client registration) |
| OAuth authorization URL | \`${urls.authorize}\` |
| OAuth token URL | \`${urls.token}\` |
| OAuth registration URL | \`${urls.register}\` |
| OAuth scope | \`olli\` |
| Website | ${urls.website} |
| Documentation | ${urls.docs} |
| Support | ${urls.supportEmail} |
| Privacy policy | ${urls.privacy} |
| Terms of service | ${urls.terms} |
| Brand color | \`${LISTING.brandColor}\` |
| Icon | \`integrations/assets/icon-512.png\` (also 256 and 64; \`logo.svg\` is the source) |
| Screenshots | \`integrations/assets/screenshot-account-picker-1200.png\` (Claude), \`screenshot-account-picker-706.png\` (ChatGPT) |

## Description (${LISTING.description.length} characters)

${LISTING.description}

## Starter prompts

${LISTING.starterPrompts.map((p) => `- ${p}`).join('\n')}

## Commands

${COMMANDS.map((c) => `- **${c.title}** (\`${c.name}\`): ${c.description}`).join('\n')}

## Tools

The hosted server has ${tools.length} tools: ${counts.read} read-only, ${counts.confirm} that publish, send or remove and so ask first, and ${tools.length - counts.read - counts.confirm} that create or edit. Every tool carries a title and all three hints. The full list with a justification for each is in \`integrations/chatgpt/${LISTING.slug}/chatgpt-app-submission.json\`.

## Test cases for reviewers

${cases(LISTING.testCases)}

### Should be refused or not trigger

${cases(LISTING.negativeTestCases)}
`,
)

console.log(`Built ${COMMANDS.length} commands and ${tools.length} tools into integrations/claude, integrations/chatgpt and integrations/dist.`)
