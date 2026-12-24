/**
 * Olli's commands: the workflows an assistant offers as slash commands or
 * starters. Each is a short brief that names the tools to use and where the
 * user must confirm. The plugin bundles ship the same commands as skills
 * (see integrations/shared/commands.mjs, which reads this list).
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

export interface Command {
  name: string
  title: string
  description: string
  /** What the user may type after the command. */
  argument: { name: string; description: string }
  /** The brief. `{input}` is replaced by what the user typed. */
  steps: string
}

const WORKSPACE = `Start with list_workspaces. If there is more than one workspace and the user has not named one, ask which to use.`

const CONFIRM = `Publishing and scheduling put posts in public under the user's name. Show the final text, the accounts and the time, and get a clear yes before calling a tool that publishes or schedules.`

export const COMMANDS: Command[] = [
  {
    name: 'new-post',
    title: 'New post',
    description: 'Write a post, choose the accounts it goes to, and publish, schedule or save it as a draft.',
    argument: { name: 'topic', description: 'What the post is about, or the text itself' },
    steps: `Create a social post in Olli Social. The user's request: {input}

1. ${WORKSPACE}
2. If the user gave a topic rather than finished text, write the post with generate_post (it applies the workspace's brand voice and block list). If they gave text, keep their words; offer improve_content only if they ask.
3. Choose where it goes with choose_social_accounts unless the user already named the accounts. Never pick accounts for them.
4. If the post goes to more than one network, offer a version per network (the versions argument of create_social_post) where length or tone should differ.
5. Ask whether to publish now, schedule (a time, or the next open posting slot from get_next_posting_slot), or save as a draft (create_draft).
6. ${CONFIRM}
7. Call create_social_post, or create_draft. Report what was created, with times in the workspace's time zone, and pass on any warning in meta.warnings.`,
  },
  {
    name: 'schedule-posts',
    title: 'Schedule posts',
    description: 'Plan several posts across the calendar, using the workspace posting windows and open slots.',
    argument: { name: 'plan', description: 'What to schedule and over what period' },
    steps: `Schedule a set of posts in Olli Social. The user's request: {input}

1. ${WORKSPACE}
2. Read what is already planned with list_calendar_events for the period, and the posting rules with list_posting_windows and list_posting_slots.
3. Choose accounts with choose_social_accounts unless the user named them.
4. Draft the posts (generate_post, or the user's own text). If they belong to a campaign, find it with list_campaigns and pass its campaign_id.
5. Lay the posts out on open slots, spread across days, and show the whole schedule as a table: date and time, account, text.
6. ${CONFIRM} Confirm the schedule as a whole, not post by post.
7. Create each one with create_social_post and scheduled_for. If a time is refused for falling outside a posting window, offer the next open slot. Finish with what was scheduled and anything that was not.`,
  },
  {
    name: 'analyze',
    title: 'Analyze a post',
    description: 'Score a draft or published post and suggest concrete improvements before it goes out.',
    argument: { name: 'post', description: 'The post text, or which draft to analyze' },
    steps: `Analyze social content with Olli Social. The user's request: {input}

1. ${WORKSPACE}
2. Find the text: use what the user pasted, or find the draft with list_drafts and get_draft.
3. Call analyze_content. Report the score, the strengths and the suggestions in plain words.
4. Offer one improved version with improve_content, and hashtags with suggest_hashtags if the network uses them. Show a before and after.
5. Change nothing in Olli unless the user asks. If they want to keep the new version, update the draft with update_draft.`,
  },
  {
    name: 'performance',
    title: 'Performance',
    description: 'Report how posts and campaigns performed over a period, with what to do next.',
    argument: { name: 'period', description: 'The period or campaign to report on, e.g. last 30 days' },
    steps: `Report social performance from Olli Social. The user's request: {input}

1. ${WORKSPACE}
2. Pick the period (default: last 30 days). Read get_analytics and list_post_metrics for it; for one campaign, get_campaign as well. Report on posts, campaigns and whole teams; do not rank or score individual people.
3. Lead with the answer: what happened to reach and engagement, and against the previous period where the data has it. Then the three best and three weakest posts, and what they have in common.
4. Say what the numbers cannot show. list_post_metrics returns coverage: some networks report views instead of impressions, and some report nothing for personal profiles. Never fill a gap with an estimate.
5. End with two or three specific next actions. Offer to draft or schedule them, but do not create anything unasked.`,
  },
  {
    name: 'comment-to-dm',
    title: 'Comment to DM',
    description: 'Send a private message with your link to people who comment a keyword on Facebook or Instagram, and check the results.',
    argument: { name: 'campaign', description: 'The post, keyword and link, or which campaign to check' },
    steps: `Set up or check a Comment to DM campaign in Olli Social. The user's request: {input}

1. ${WORKSPACE} Changing campaigns needs workspace admin; members can read them.
2. Call list_comment_campaigns to find the one the user means, or to avoid a duplicate. If they only want results, go to step 9.
3. Pick the account with list_social_accounts: a Facebook Page or an Instagram professional account. Ask which; never pick it for them.
4. Ask whether it covers every post or one. For one, call list_comment_campaign_posts and pass the chosen post's id, title and url as post_external_id, post_title and post_url.
5. Agree the keywords, the link and the message, and optionally a public reply under the comment. Only the public reply accepts spintax such as {Sent|Just sent it}!; private messages are sent as written.
6. Agree what to ask for, if anything, and be honest about what Olli can check. It sees the comment and the person's reply. It can check a follow on Instagram only, after they reply. Likes, shares and sends to a friend can only be asked for, never checked. The link is never withheld, so do not promise or write that it depends on any of these. Olli adds the request to the message itself.
7. Call create_comment_campaign. It is created off. Read problems in the result. If one mentions Meta approval or reconnecting an account, tell the user plainly and stop: you cannot fix it from here. Fix any other with update_comment_campaign.
8. Show the user exactly what will be sent: the account, the post, the keywords, the public reply, each private message with the link, and what is asked for. Say that turning it on sends real private messages to members of the public in the company's name. Call enable_comment_campaign only after an explicit yes.
9. Read results with get_comment_campaign (commented, delivered, waiting, failed) and list_comment_campaign_contacts. Report failures with their errors, and never say someone liked, shared or sent a post. To stop a campaign, use disable_comment_campaign; deleting it also removes the people list, and anyone waiting will not get the link.`,
  },
  {
    name: 'choose-platforms',
    title: 'Choose platforms',
    description: 'Pick which connected social accounts in a workspace to post to.',
    argument: { name: 'workspace', description: 'The workspace, if you have more than one' },
    steps: `Help the user choose which connected social accounts to use in Olli Social. The user's request: {input}

1. ${WORKSPACE}
2. Call choose_social_accounts. Where the assistant can show it, the user ticks accounts in a picker; otherwise list the accounts grouped by network and ask.
3. Repeat the choice back by network and account name, and use those social_account_ids for the posts that follow in this conversation.
4. If an account needs reconnecting, or a network the user wants is missing, say that it is connected in Olli under Settings, Integrations. Accounts cannot be connected from here.`,
  },
  {
    name: 'campaign-from-context',
    title: 'Campaign from context',
    description: 'Turn a launch brief from another tool (Linear, Notion, Drive, Slack) into an Olli campaign with posts.',
    argument: { name: 'source', description: 'Where the context is, e.g. "the Atlas launch project in Linear"' },
    steps: `Create an Olli Social campaign from context that lives in another tool. The user's request: {input}

1. Gather the context with the tools the user has connected: for example the project, its milestones, documents and target date in Linear; a brief in Notion or Google Drive; a launch thread in Slack. Read it; do not ask the user to paste what a connected tool can give you. If the source they named is not connected, say so and ask them to connect it or paste the brief.
2. ${WORKSPACE}
3. Read what Olli already knows: get_workspace (brand voice), list_products, list_icps, list_industries, list_teams, and list_campaigns to avoid a duplicate.
4. Propose the campaign before creating anything: title, purpose (awareness, conversion, engagement or nurture), start and end dates taken from the launch date, platforms, three to five key messages (messaging_snippets) drawn from the source, and the products, audiences and teams it should link to. Say which facts came from the source, and flag anything you had to assume.
5. After the user agrees, call create_campaign with status draft unless they ask for active. Create a missing product or ICP only if they agree.
6. Offer a first set of posts: campaign_generate for ideas, then drafts with create_draft linked by campaign_id, spread across before, on and after launch day. Schedule or publish only through the same confirmation as any post: ${CONFIRM}
7. Keep confidential details out of posts. A launch brief often holds internal dates, names and numbers: use only what the user confirms is public.`,
  },
  {
    name: 'setup-teams',
    title: 'Set up teams',
    description: 'Create teams with context, sort coworkers into them from a directory or Slack, and send invitations.',
    argument: { name: 'source', description: 'Where your coworkers are, e.g. Google Workspace or Slack' },
    steps: `Set up teams and people in Olli Social from another tool. The user's request: {input}

1. ${WORKSPACE} Changing teams and inviting people needs workspace admin.
2. Find the people with the tools the user has connected: a company directory such as Google Workspace, Slack members and channels, an HR tool, or a spreadsheet. Collect name, work email and whatever says which team they are in (department, title, channel membership). If no such tool is connected, ask the user to connect one or paste a list.
3. Read what exists: list_teams, list_memberships and list_invitations, so nobody is invited twice.
4. Propose the teams. For each: a name, a description of what the team does, and metadata that will help later planning (department, region, products, audience, the source group it came from). Sort people into teams, and list separately anyone you could not place.
5. Show the whole plan as a table: person, email, role (member unless told otherwise), teams. State how many invitation emails will be sent and that each pending invitation holds a seat on the plan (get_billing shows the seats). Get a clear yes. Never invite someone the user has not seen in that table.
6. Create the teams with create_team, add existing members with add_team_member, and invite everyone else with invite_members, passing each person's team_ids so they join their teams when they accept.
7. Report who was invited, who was already a member, and anyone the API refused, with its reason.`,
  },
  {
    name: 'plan-quarter',
    title: 'Plan the quarter',
    description: 'Plan a quarter of launches and social releases: campaigns, owners and a posting calendar.',
    argument: { name: 'quarter', description: 'The quarter and where the launch plans live' },
    steps: `Plan a quarter of launches and social releases in Olli Social. The user's request: {input}

1. ${WORKSPACE}
2. Gather the launches from the tools the user has connected (a roadmap in Linear, a plan in Notion or Drive): name, date, owner, audience and status for each. List anything undated or uncertain separately.
3. Read Olli: list_teams and list_memberships (who can post and for which team), list_campaigns and list_calendar_events for the quarter (what is already planned), list_posting_windows, and list_post_metrics for the last 90 days (what has worked).
4. Propose the plan in one view: one campaign per launch, with its dates, purpose, owning team, key messages, and a posting rhythm (for example teaser, launch day, follow-ups), plus an always-on thread between launches. Show the quarter as a week-by-week table and point out clashes and thin weeks.
5. Agree the plan with the user before creating anything. Then create the campaigns with create_campaign (status draft, team_ids for the owning teams), and drafts for the first launch with create_draft. Leave later launches as campaigns with key messages until closer to the date, unless the user wants every draft now.
6. Schedule only what the user confirms: ${CONFIRM}
7. Finish with what now exists in Olli (campaigns, drafts, scheduled posts), what is still to decide, and a suggested date to review performance with the performance command.`,
  },
]

export function renderCommand(command: Command, input: string | undefined): string {
  return command.steps.replace('{input}', input?.trim() || '(nothing more was given; ask what they have in mind)')
}

export function registerPrompts(server: McpServer) {
  for (const command of COMMANDS) {
    server.registerPrompt(
      command.name,
      {
        title: command.title,
        description: command.description,
        argsSchema: { [command.argument.name]: z.string().optional().describe(command.argument.description) },
      },
      (args) => ({
        messages: [
          {
            role: 'user' as const,
            content: { type: 'text' as const, text: renderCommand(command, args[command.argument.name]) },
          },
        ],
      }),
    )
  }
}
