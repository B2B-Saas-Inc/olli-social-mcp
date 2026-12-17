import { readFileSync } from 'node:fs'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { OlliClient } from '../client.js'

/** The picker shown by assistants that render MCP Apps (Claude, ChatGPT). */
export const PICKER_URI = 'ui://olli/choose-accounts.html'
const MCP_APP_HTML = 'text/html;profile=mcp-app'

// One self-contained page: no scripts, styles, fonts or requests from elsewhere,
// so it needs no content security policy exceptions.
let pickerHtml: string | undefined
const loadPicker = () =>
  (pickerHtml ??= readFileSync(new URL('./widgets/choose-accounts.html', distRoot()), 'utf-8'))

/** src/ when run from source, dist/ when built: the widget sits beside both. */
function distRoot(): URL {
  return new URL(import.meta.url.includes('/src/tools/') ? '../' : './', import.meta.url)
}

interface Account {
  id: string
  platform: string
  account_type?: string
  name?: string
  handle?: string
  needs_reconnect?: boolean
}

export function registerAccountPickerTools(server: McpServer, client: OlliClient) {
  server.registerResource(
    'choose-social-accounts',
    PICKER_URI,
    { title: 'Choose social accounts', description: 'Tick the connected accounts a post should go to.', mimeType: MCP_APP_HTML },
    async () => ({
      contents: [{ uri: PICKER_URI, mimeType: MCP_APP_HTML, text: loadPicker(), _meta: { ui: { prefersBorder: true } } }],
    }),
  )

  server.registerTool(
    'choose_social_accounts',
    {
      description:
        "Ask the user which of the workspace's connected social accounts to use, before creating, scheduling or publishing a post when they have not said where it should go. In assistants that can show it, the user ticks accounts in a picker and their choice arrives as their next message, with each social_account_id. Otherwise the result lists the accounts by network: ask the user to pick, and never choose for them. Accounts marked needs_reconnect cannot be posted to until reconnected in Olli.",
      inputSchema: z.object({ workspace_id: z.string().describe('Workspace slug or UUID') }).strict(),
      _meta: { ui: { resourceUri: PICKER_URI }, 'openai/outputTemplate': PICKER_URI },
    },
    async ({ workspace_id }) => {
      const response = await client.get<{ data?: Account[] }>(`/workspaces/${workspace_id}/social_accounts`)
      const accounts = (Array.isArray(response?.data) ? response.data : []).map(
        ({ id, platform, account_type, name, handle, needs_reconnect }) => ({
          id,
          platform,
          ...(account_type ? { account_type } : {}),
          ...(name ? { name } : {}),
          ...(handle ? { handle } : {}),
          needs_reconnect: Boolean(needs_reconnect),
        }),
      )
      const lines = accounts.map(
        (a) => `- ${a.platform}: ${a.name ?? a.handle ?? 'account'} (${a.account_type ?? 'account'}, social_account_id ${a.id})${a.needs_reconnect ? ' — needs reconnecting' : ''}`,
      )
      const text = accounts.length
        ? `Connected accounts in this workspace. Ask the user which to use; do not pick for them.\n${lines.join('\n')}`
        : 'No social accounts are connected to this workspace. The user can connect one in Olli under Settings, Integrations.'
      return { content: [{ type: 'text', text }], structuredContent: { workspace_id, accounts } }
    },
  )
}
