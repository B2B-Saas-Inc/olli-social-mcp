import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { OlliClient } from './client.js'
import { annotateTools } from './annotations.js'
import { registerPrompts } from './prompts.js'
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
import { registerCommentCampaignTools } from './tools/comment_campaigns.js'
import { registerGoalTools } from './tools/goals.js'
import { registerAgentTools } from './tools/agents.js'

import { registerPeopleTools } from './tools/people.js'
import { registerAccountPickerTools } from './tools/account_picker.js'

export const SERVER_NAME = 'olli'
export const SERVER_VERSION = '0.6.1'

/**
 * Tools that read a file from the machine the server runs on. That is the
 * user's own computer when they run the server themselves; on the hosted
 * server it would be Olli's, so these tools are left out there.
 */
export const LOCAL_FILE_TOOLS = ['upload_workspace_logo', 'create_studio_template', 'save_studio_render']

/**
 * Tools left off the hosted server because assistant directories do not list them:
 * one ranks named coworkers, and the rest follow people who are not told about it
 * (profiles under watch, visitors to a website). They stay available to someone who
 * runs the server themselves.
 */
export const SELF_HOSTED_ONLY_TOOLS = [
  'get_leaderboard',
  'list_tracked_profiles',
  'get_tracked_profile',
  'create_tracked_profile',
  'delete_tracked_profile',
  'list_pixel_configs',
  'create_pixel_config',
  'delete_pixel_config',
  'get_pixel_snippet',
  'list_visitor_sessions',
  'get_visitor_session',
  'get_visitor_stats',
]

export interface BuildOptions {
  /** True on the hosted server, which serves many people over HTTP. */
  hosted?: boolean
}

/** A server with every tool and command, acting for whoever `client` signs requests as. */
export function buildServer(client: OlliClient, { hosted = false }: BuildOptions = {}): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, title: 'Olli Social', version: SERVER_VERSION },
    {
      // zod builds one issue for every invalid element, so one oversized call can
      // stall the server (GHSA-mrhx-c7xc-m3w5). The SDK counts array elements and
      // object members in a call's arguments and rejects it before zod runs.
      maxToolInputElements: 10_000,
      instructions:
        'Olli Social plans, writes, schedules and publishes social posts for a team. Workspace tools take a workspace_id (slug or UUID) from list_workspaces. Before publishing or scheduling, show the user the text, the accounts and the time and get their yes; use choose_social_accounts when they have not said where a post goes. Never invite people, publish or turn on a Comment to DM campaign on your own initiative.',
    },
  )

  registerWorkspaceTools(server, client)
  registerCampaignTools(server, client)
  registerDraftTools(server, client)
  registerCalendarTools(server, client)
  registerAssetTools(server, client, { hosted })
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
  registerCommentCampaignTools(server, client)
  registerGoalTools(server, client)
  registerAgentTools(server, client)
  registerPeopleTools(server, client)
  registerAccountPickerTools(server, client)

  if (hosted) removeTools(server, [...LOCAL_FILE_TOOLS, ...SELF_HOSTED_ONLY_TOOLS])
  registerPrompts(server)
  annotateTools(server)
  return server
}

function removeTools(server: McpServer, names: string[]): void {
  const tools = (server as unknown as { _registeredTools: Record<string, { remove(): void }> })._registeredTools
  for (const name of names) {
    if (!tools[name]) throw new Error(`${name} is not a registered tool`)
    tools[name].remove()
  }
}
