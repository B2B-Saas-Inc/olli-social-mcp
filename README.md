# @b2b-saas-inc/olli-mcp-server

MCP server for [Olli Social](https://ollisocial.com). It lets an AI assistant write, schedule and publish posts, run campaigns and set up teams in your Olli workspace.

There are two ways to use it:

- **Hosted**, at `https://mcp.ollisocial.com/mcp`. Nothing to install: add the address to your assistant and sign in to Olli when it asks. This is what the Claude and ChatGPT plugins use. See [Hosted server](#hosted-server).
- **On your computer**, with an API key. See [Installation](#installation).

The plugin packages for Claude and ChatGPT, and how to submit them, are in [`integrations/`](integrations/README.md).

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

Generate an API key in your Olli Social profile settings under **API Keys**.

## Configuration

| Variable | Required | Default |
|---|---|---|
| `OLLI_API_KEY` | Yes | — |
| `OLLI_BASE_URL` | No | `https://api.ollisocial.com/v1` |
| `OLLI_MCP_ANALYTICS` | No | On. Set to `false` to turn analytics off. |
| `DO_NOT_TRACK` | No | Unset. Set to `1` to turn analytics off. |
| `OLLI_MCP_POSTHOG_KEY` | No | The project token of Olli Social's PostHog project |
| `OLLI_MCP_POSTHOG_HOST` | No | `https://us.i.posthog.com` |

## Hosted server

`olli-mcp-http` (or `npm run start:http`) serves the same tools over Streamable HTTP at `/mcp`, for many people at once. It holds no keys and keeps no sessions. Each request carries the caller's own Olli access token, which the server passes to the Olli API, so every call runs with that person's role.

A request without a valid token gets a `401` that points the assistant to `/.well-known/oauth-protected-resource`, which names Olli's API as the authorization server. The assistant registers itself there, the person signs in to Olli and approves, and the assistant comes back with a token. Tokens last an hour and are refreshed; a person can disconnect an assistant in Olli under **Connect with an agent**.

| Variable | Default | |
|---|---|---|
| `PORT` | `8080` | |
| `OLLI_MCP_PUBLIC_URL` | `https://mcp.ollisocial.com` | The address people reach this server at |
| `OLLI_BASE_URL` | `https://api.ollisocial.com/v1` | The Olli API |
| `OLLI_AUTH_SERVER` | The origin of `OLLI_BASE_URL` | Where assistants register and get tokens |
| `OPENAI_APPS_CHALLENGE` | Unset | The domain verification token from OpenAI, served at `/.well-known/openai-apps-challenge` |

The hosted server differs from the local one in two ways. It leaves out the three tools that read a file from the machine it runs on (`upload_workspace_logo`, `create_studio_template`, `save_studio_render`), and it sends no usage analytics. `upload_asset` is there too, but for videos only and in two steps: it returns a one-time upload address and a `curl` command, the file is uploaded straight to storage, and a second call creates the asset. `import_asset_from_url` makes Olli download a video from a public link.

`Dockerfile` and `fly.toml` deploy it to Fly.io: `fly deploy`. `GET /health` answers `200` when it is up.

## Commands

The server offers nine prompts, which assistants show as commands. The plugins ship the same nine as skills.

| Command | What it does |
|---|---|
| `new-post` | Write a post, choose the accounts it goes to, and publish, schedule or save it as a draft |
| `schedule-posts` | Plan several posts across the calendar, using the workspace posting windows and open slots |
| `analyze` | Score a draft or published post and suggest improvements |
| `performance` | Report how posts and campaigns performed over a period |
| `comment-to-dm` | Send a private message with a link to people who comment a keyword, and check the results |
| `choose-platforms` | Pick which connected social accounts in a workspace to post to |
| `campaign-from-context` | Turn a launch brief from another tool (Linear, Notion, Drive, Slack) into a campaign with posts |
| `setup-teams` | Create teams with context, sort coworkers into them from a directory or Slack, and invite them |
| `plan-quarter` | Plan a quarter of launches and social releases |

`choose_social_accounts` shows a picker of the workspace's connected accounts in assistants that support MCP Apps, and a plain list elsewhere. `invite_members` invites up to 50 people in one call, each with a role and teams.

Every tool carries a title and the `readOnlyHint`, `destructiveHint` and `openWorldHint` annotations. Tools that publish, schedule, send or delete are marked destructive, so assistants ask before running them.

## Limits

One tool call can carry at most 10,000 list items and object fields in its arguments, counted together. A larger call is rejected before any request is made to the Olli API.

## Local files

`upload_workspace_logo` reads the image your agent names from your computer and uploads it as the workspace logo, which anyone with its URL can view. It accepts only files that start like a PNG, JPEG, GIF or WebP image, up to 5 MB.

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

## Tools (223)

The table lists the main ones. Some need a plan or a module: posting to X, own short link domains, Studio and visitor sessions need the Team or Custom plan, the Feed needs its module, the writing agents need the ai-agents module, and Comment to DM needs its module. Otherwise the API refuses them with a message that the tools pass on.

| Category | Tools |
|---|---|
| Workspaces | `list_workspaces`, `get_workspace`, `update_workspace`, `upload_workspace_logo`, `list_memberships`, `update_membership`, `remove_membership`, `list_invitations`, `create_invitation`, `delete_invitation`, `get_feature_flags`, `get_plan_features` |
| Campaigns | `list_campaigns`, `get_campaign`, `create_campaign`, `update_campaign`, `delete_campaign` |
| Drafts | `list_drafts`, `get_draft`, `create_draft`, `update_draft`, `delete_draft`, `publish_draft`, `schedule_draft` |
| Calendar | `list_calendar_events`, `get_calendar_event`, `create_calendar_event`, `update_calendar_event`, `delete_calendar_event` |
| Assets | `list_assets`, `get_asset`, `create_asset`, `upload_asset`, `import_asset_from_url`, `delete_asset`, `merge_asset_sizes`, `split_asset_size`, `make_main_asset_size`, `fetch_link_image` |
| Posting | `list_social_accounts`, `create_social_post` |
| Feed | `list_feed_items`, `list_feed_approvals`, `preview_link`, `clip_to_feed`, `get_feed_item`, `approve_feed_item`, `dismiss_feed_item`, `restore_feed_item`, `pin_feed_item`, `unpin_feed_item`, `get_feed_settings`, `update_feed_settings` |
| Posting windows | `list_posting_windows`, `create_posting_window`, `update_posting_window`, `delete_posting_window`, `update_posting_settings`, `list_posting_slots`, `get_next_posting_slot` |
| Automations | `list_automations`, `get_automation`, `create_automation`, `update_automation`, `enable_automation`, `disable_automation`, `test_automation`, `list_automation_runs`, `delete_automation`, `rotate_automation_secret`, `approve_draft` |
| Comment to DM | `list_comment_campaigns`, `get_comment_campaign`, `create_comment_campaign`, `update_comment_campaign`, `enable_comment_campaign`, `disable_comment_campaign`, `delete_comment_campaign`, `list_comment_campaign_contacts`, `list_comment_campaign_posts` |
| Agents | `start_agent_run`, `get_agent_run`, `list_agent_runs` |
| Goals | `list_my_goals`, `create_my_goal`, `update_my_goal`, `delete_my_goal`, `get_my_streak`, `get_my_next_actions` |
| Mentions | `search_mentions`, `search_bluesky_mentions`, `create_mention`, `get_mentions` |
| Short links | `get_short_link_settings`, `update_short_link_settings`, `list_short_link_domains`, `add_short_link_domain`, `check_short_link_domain`, `delete_short_link_domain`, `list_short_links` |
| Studio | `list_studio_templates`, `get_studio_template`, `create_studio_template`, `generate_studio_template`, `create_blank_studio_template`, `import_studio_template_from_figma`, `update_studio_template`, `delete_studio_template`, `duplicate_studio_template`, `retry_studio_template`, `suggest_studio_copy`, `list_studio_renders`, `save_studio_render`, `create_studio_image` |
| ICPs | `list_icps`, `create_icp`, `update_icp`, `delete_icp` |
| Industries | `list_industries`, `create_industry`, `update_industry`, `delete_industry` |
| Products | `list_products`, `create_product`, `update_product`, `delete_product` |
| Teams | `list_teams`, `get_team`, `create_team`, `update_team`, `delete_team`, `list_team_members`, `add_team_member`, `remove_team_member` |
| AI | `generate_post`, `improve_content`, `create_variations`, `suggest_hashtags`, `analyze_content`, `get_ai_usage`, `campaign_generate`, `avatar_chat`, `list_avatar_conversations`, `get_avatar_conversation` |
| Analytics | `get_analytics`, `list_post_metrics`, `sync_x_post_metrics` |
| Amplification | `list_amplification_posts`, `get_amplification_post`, `create_amplification_post`, `delete_amplification_post` |
| Leaderboard | `get_leaderboard` |
| Integrations | `list_integrations`, `get_linkedin_organizations`, `select_linkedin_organization`, `sync_linkedin`, `get_linkedin_analytics`, `disconnect_integration`, `get_figma_connection`, `get_figma_connect_link`, `disconnect_figma` |
| Notifications | `list_notifications`, `mark_notification_read`, `mark_all_notifications_read`, `delete_notification` |
| Support | `list_support_tickets`, `get_support_ticket`, `create_support_ticket`, `list_ticket_messages`, `reply_to_ticket` |
| Billing | `get_billing`, `list_invoices` |

All workspace-scoped tools require a `workspace_id` (slug or UUID, e.g. `"olli-demo"`).

## Development

```bash
npm install
OLLI_API_KEY=olli_sk_... npm run dev
npm run build
npm test
```

`npm test` calls every tool with the network stubbed out and fails if a request does not match a route in `test/fixtures/olli-app-routes.txt`. When `olli-social-app` routes change, refresh that file from an `olli-social-app` checkout of `main`:

```bash
OLLI_APP_COMMIT=$(git rev-parse HEAD) bin/rails runner /path/to/olli-social-mcp/scripts/export-rails-routes.rb > /path/to/olli-social-mcp/test/fixtures/olli-app-routes.txt
```

## License

MIT
