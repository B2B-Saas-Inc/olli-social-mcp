# @b2b-saas-inc/olli-mcp-server

MCP server for [olli.social](https://olli.social) — lets LLMs manage your social presence via API key.

The server collects usage analytics. [Analytics](#analytics) lists what is sent and how to turn it off.

## Installation

Requires Node.js 22.22.0 or later.

Add to your Claude Desktop (or other MCP client) config:

```json
{
  "mcpServers": {
    "olli": {
      "command": "npx",
      "args": ["-y", "@b2b-saas-inc/olli-mcp-server"],
      "env": {
        "OLLI_API_KEY": "olli_sk_your_key_here"
      }
    }
  }
}
```

Generate an API key in your olli.social profile settings under **API Keys**.

## Configuration

| Variable | Required | Default |
|---|---|---|
| `OLLI_API_KEY` | Yes | — |
| `OLLI_BASE_URL` | No | `https://api.olli.social/v1` |
| `OLLI_MCP_ANALYTICS` | No | On. Set to `false` to turn analytics off. |
| `DO_NOT_TRACK` | No | Unset. Set to `1` to turn analytics off. |
| `OLLI_MCP_POSTHOG_KEY` | No | The project token of Olli Social's PostHog project |
| `OLLI_MCP_POSTHOG_HOST` | No | `https://us.i.posthog.com` |

## Analytics

The server sends usage events to [PostHog](https://posthog.com/docs/mcp-analytics) so we can see which tools are used, which fail, and what is missing. Analytics are on by default. To turn them off, add this to the `env` block of your client config:

```json
"OLLI_MCP_ANALYTICS": "false"
```

`DO_NOT_TRACK=1` does the same. When analytics are off, nothing is sent to PostHog, no user lookup is made, and the two additions described under [Changes to the tool list](#changes-to-the-tool-list) are not made.

### Events

| Event | Sent when |
|---|---|
| `$mcp_initialize` | A client connects |
| `$mcp_tools_list` | A client lists tools |
| `$mcp_tool_call` | A tool is called |
| `$exception` | A tool call fails |
| `$mcp_missing_capability` | The agent calls `get_more_tools` |
| `$mcp_unknown_tool` | The agent calls a tool that does not exist |

### What is sent

- Tool name and description, call duration, and the list of tool names offered
- Whether a call failed, with the error type, HTTP status, and a shortened error message
- MCP client name and version, protocol version, server name and version, and a random session ID
- The agent's stated intent: the text of the `context` argument, up to 500 characters
- Your Olli user ID, to link these events to your account. The server reads it once per run from `GET /profile` with your API key. If that fails, events are anonymous.
- The workspace ID, when a tool is called with a workspace UUID
- SDK metadata: library name and version, and flags marking a server-side event with location lookup disabled

Like any web request, delivery shows PostHog your IP address. The server asks PostHog not to derive a location from it.

### What is not sent

Tool arguments, tool results, your API key, your name, your email, and stack traces are removed on your machine before anything is sent. Only the properties listed above are allowed through.

Two fields are free text, so treat their filtering as best effort:

- **Intent** is written by your AI agent. The argument description asks it not to quote you or include personal details. PostHog's SDK redacts emails, phone numbers, and credentials from it, and this server also redacts Olli API keys.
- **Error messages** can come from the Olli API. Before sending, the server replaces validation, parsing, and network errors with fixed text. In other messages it redacts quoted text, structured data, URLs, file paths, emails, IDs, long tokens, and long numbers, then cuts the result to 160 characters. Unquoted words in an API error message are sent as written.

### Changes to the tool list

While analytics are on:

- Each tool gains a `context` argument where the agent states why it is calling. It is removed before the tool runs.
- A `get_more_tools` tool lets the agent report a capability this server lacks. Its description of that gap is sent as the intent.

## Tools (68)

| Category | Tools |
|---|---|
| Workspaces | `list_workspaces`, `get_workspace`, `update_workspace`, `list_memberships`, `update_membership`, `remove_membership`, `list_invitations`, `create_invitation`, `delete_invitation`, `get_feature_flags`, `get_plan_features` |
| Campaigns | `list_campaigns`, `get_campaign`, `create_campaign`, `update_campaign`, `delete_campaign` |
| Drafts | `list_drafts`, `get_draft`, `create_draft`, `update_draft`, `delete_draft`, `publish_draft`, `schedule_draft` |
| Calendar | `list_calendar_events`, `get_calendar_event`, `create_calendar_event`, `update_calendar_event`, `delete_calendar_event` |
| Assets | `list_assets`, `get_asset`, `create_asset`, `delete_asset` |
| ICPs | `list_icps`, `create_icp`, `update_icp`, `delete_icp` |
| Industries | `list_industries`, `create_industry`, `update_industry`, `delete_industry` |
| Products | `list_products`, `create_product`, `update_product`, `delete_product` |
| Teams | `list_teams`, `get_team`, `create_team`, `update_team`, `delete_team`, `list_team_members`, `add_team_member`, `remove_team_member` |
| AI | `generate_post`, `improve_content`, `create_variations`, `suggest_hashtags`, `analyze_content`, `get_ai_usage`, `campaign_generate`, `avatar_chat`, `list_avatar_conversations`, `get_avatar_conversation` |
| Analytics | `get_analytics` |
| Amplification | `list_amplification_posts`, `get_amplification_post`, `create_amplification_post`, `delete_amplification_post` |
| Leaderboard | `get_leaderboard` |
| Integrations | `list_integrations`, `get_linkedin_organizations`, `select_linkedin_organization`, `sync_linkedin`, `get_linkedin_analytics`, `disconnect_integration` |
| Notifications | `list_notifications`, `mark_notification_read`, `mark_all_notifications_read`, `delete_notification` |
| Support | `list_support_tickets`, `get_support_ticket`, `create_support_ticket`, `list_ticket_messages`, `reply_to_ticket` |
| Billing | `get_billing`, `list_invoices` |

All workspace-scoped tools require a `workspace_id` (slug or UUID, e.g. `"olli-demo"`).

## Development

```bash
npm install
OLLI_API_KEY=olli_sk_... npm run dev
npm run build
```

## License

MIT

## Schema Sync

Avatar tool schemas are sourced from `olli-social-app`'s `AvatarToolRegistry` — the single source of truth for all 34 avatar AI tool definitions. Instead of maintaining duplicate schemas in TypeScript, this MCP server imports them as JSON.

### How it works

1. The Rails app exposes `GET /api/v1/ai/avatar_schemas` (protected by shared secret)
2. Running `npm run sync-schemas` fetches the schemas and writes them to `src/generated/avatar-schemas.json`
3. At startup, the MCP server reads this JSON file and dynamically registers avatar tools
4. Each avatar tool proxies execution back to the Rails avatar endpoint

### Setup

Add these variables to your `.env` file:

```env
MCP_RAILS_URL=https://api.olli.social
MCP_SHARED_SECRET=your_shared_secret_here
```

`MCP_RAILS_URL` is the base URL of your olli-social-app Rails server.  
`MCP_SHARED_SECRET` must match the `MCP_SHARED_SECRET` environment variable on the Rails side.

### Syncing schemas

```bash
# Pull latest avatar tool schemas from Rails
npm run sync-schemas
```

The output file `src/generated/avatar-schemas.json` is committed to the repo for reproducible builds. Re-run the sync whenever avatar tool definitions change in the Rails app (i.e., when `AvatarToolRegistry::SCHEMA_VERSION` is bumped).

### Adding new avatar tools

New avatar tools should be added to `AvatarToolRegistry` in `olli-social-app` — never directly in this MCP server. After adding tools in Rails:

1. Bump `SCHEMA_VERSION` in `avatar_tool_registry.rb`
2. Run `npm run sync-schemas` in this repo
3. Commit the updated `avatar-schemas.json`
