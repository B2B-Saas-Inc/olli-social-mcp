#!/usr/bin/env node
import { startAnalytics } from './analytics.js'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { OlliClient } from './client.js'
import { registerWorkspaceTools } from './tools/workspaces.js'
import { registerCampaignTools } from './tools/campaigns.js'
import { registerDraftTools } from './tools/drafts.js'
import { registerCalendarTools } from './tools/calendar.js'
import { registerAssetTools } from './tools/assets.js'
import { registerIcpTools } from './tools/icps.js'
import { registerIndustryTools } from './tools/industries.js'
import { registerProductTools } from './tools/products.js'
import { registerTeamTools } from './tools/teams.js'
import { registerAnalyticsTools } from './tools/analytics.js'
import { registerAmplificationTools } from './tools/amplification.js'
import { registerLeaderboardTools } from './tools/leaderboard.js'
import { registerAiTools } from './tools/ai.js'
import { registerNotificationTools } from './tools/notifications.js'
import { registerIntegrationTools } from './tools/integrations.js'
import { registerSupportTools } from './tools/support.js'
import { registerBillingTools } from './tools/billing.js'
import { registerPixelTools } from './tools/pixel.js'
import { registerRssTools } from './tools/rss.js'
import { registerTrackedProfileTools } from './tools/tracked_profiles.js'
import { registerSettingsTools } from './tools/settings.js'
import { registerGamificationTools } from './tools/gamification.js'
import { registerContentConfigTools } from './tools/content_config.js'
import { registerSocialPostingTools } from './tools/social_posting.js'
import { registerMentionTools } from './tools/mentions.js'
import { registerShortLinkTools } from './tools/short_links.js'
import { registerStudioTools } from './tools/studio.js'
import { registerFeedTools } from './tools/feed.js'
import { registerPostingWindowTools } from './tools/posting_windows.js'
import { registerAutomationTools } from './tools/automations.js'
import { registerGoalTools } from './tools/goals.js'

// stdout carries the MCP protocol and nothing else. The transport writes to
// process.stdout directly, so send every library's console logging to stderr.
console.log = console.info = console.debug = console.error

const server = new McpServer(
  {
    name: 'olli',
    version: '0.4.0',
  },
  // zod builds one issue for every invalid element, so one oversized call can
  // stall the server (GHSA-mrhx-c7xc-m3w5). The SDK counts array elements and
  // object members in a call's arguments and rejects it before zod runs.
  { maxToolInputElements: 10_000 },
)

const client = new OlliClient()

registerWorkspaceTools(server, client)
registerCampaignTools(server, client)
registerDraftTools(server, client)
registerCalendarTools(server, client)
registerAssetTools(server, client)
registerIcpTools(server, client)
registerIndustryTools(server, client)
registerProductTools(server, client)
registerTeamTools(server, client)
registerAnalyticsTools(server, client)
registerAmplificationTools(server, client)
registerLeaderboardTools(server, client)
registerAiTools(server, client)
registerNotificationTools(server, client)
registerIntegrationTools(server, client)
registerSupportTools(server, client)
registerBillingTools(server, client)
registerPixelTools(server, client)
registerRssTools(server, client)
registerTrackedProfileTools(server, client)
registerSettingsTools(server, client)
registerGamificationTools(server, client)
registerContentConfigTools(server, client)
registerSocialPostingTools(server, client)
registerMentionTools(server, client)
registerShortLinkTools(server, client)
registerStudioTools(server, client)
registerFeedTools(server, client)
registerPostingWindowTools(server, client)
registerAutomationTools(server, client)
registerGoalTools(server, client)

// Must run after every tool is registered and before connect.
await startAnalytics(server, client)

const transport = new StdioServerTransport()
server.connect(transport).catch((err) => {
  console.error('Fatal MCP error:', err)
  process.exit(1)
})
