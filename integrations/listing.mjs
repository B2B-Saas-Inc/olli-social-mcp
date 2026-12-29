/**
 * Everything a gallery listing asks for, in one place. The plugin manifests,
 * the ChatGPT submission file and LISTING.md are all generated from this, so a
 * name or address is changed here and nowhere else.
 */

import { readFileSync } from 'node:fs'

// The listing version follows the server's package version, so a release
// cannot leave the gallery packages describing an older build.
const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

export const LISTING = {
  slug: 'olli-social',
  name: 'Olli Social',
  version,
  developer: 'Olli Social',
  license: 'MIT',

  // 29 characters: ChatGPT allows 30.
  tagline: 'Plan and publish social posts',
  // Claude allows 200.
  oneLiner:
    'Write, schedule and publish social posts, run campaigns, and set up your team in Olli Social, from your assistant.',
  description: `Olli Social is where a marketing team plans and publishes its social posts. This connects your assistant to your Olli workspace, so you can do that work in conversation.

What you can do:
- Write a post in your brand voice, choose the accounts it goes to, and publish it, schedule it or save it as a draft.
- Schedule a batch of posts across the calendar, using your workspace's posting windows and open slots.
- Score a draft before it goes out, and report how posts and campaigns performed.
- Turn a launch brief from another tool, such as a Linear project or a Notion page, into a campaign with posts.
- Create teams with context about what each one does, sort your coworkers into them from Google Workspace or Slack, and invite them.
- Plan a whole quarter of launches and social releases.
- Set up Comment to DM campaigns, which send your link privately to people who comment a keyword.

The assistant acts as you, with your role in each workspace. It shows you the text, the accounts and the time, and asks before it publishes, schedules, invites anyone or turns on private messages. You sign in to Olli when you connect, and you can disconnect at any time in Olli under "Connect with an agent". Besides publishing and inviting, it can delete records in your workspace and change who has access to it; the README lists everything.`,

  // Kept apart from the description: ChatGPT's listing may not mention plans or pricing.
  requirements: 'You need an Olli Social account on a Team or Custom plan.',

  // Directories ask for a plain account of everything the server can do in the user's name.
  actions: [
    ['Publish and schedule', 'Publish a post to your connected LinkedIn, X, Facebook, Instagram, Threads, Bluesky and YouTube accounts, schedule one for later, and approve a held draft so it goes out.'],
    ['Send', 'Send workspace invitations by email, reply in your LinkedIn conversations, and open or reply to a support ticket with Olli. Turn on a Comment to DM campaign, which sends private messages to people who comment on your posts.'],
    ['Create and change', 'Create and edit drafts, campaigns, calendar entries, teams, automations, Comment to DM campaigns, assets, brand settings and workspace settings.'],
    ['Delete', 'Delete drafts, campaigns, calendar entries, teams, assets, automations, Comment to DM campaigns, feeds, templates and similar records in your workspace.'],
    ['Change access', "Invite and remove members, change a member's role, create and delete API keys, disconnect a social account, and replace an automation's signing secret."],
    ['Read', 'Read your workspace: posts and their numbers, campaigns, the calendar, teams and members, settings, and your plan and invoices.'],
  ],
  never: 'It cannot make payments or change your plan. It does not rank or score your coworkers, and it does not follow other people or the visitors to your website.',

  categories: ['Marketing', 'Social media', 'Productivity'],
  // ChatGPT takes one category from its own fixed list, which has no marketing entry.
  chatgptCategory: 'Business & Operations',
  keywords: ['social media', 'linkedin', 'scheduling', 'campaigns', 'marketing', 'content calendar'],
  brandColor: '#244160',

  urls: {
    mcp: 'https://mcp.ollisocial.com/mcp',
    website: 'https://ollisocial.com',
    docs: 'https://ollisocial.com/docs',
    support: 'mailto:support@ollisocial.com',
    // ChatGPT accepts only an HTTPS address for support; this is the Help Center.
    supportPage: 'https://ollisocial.com/docs',
    supportEmail: 'support@ollisocial.com',
    privacy: 'https://ollisocial.com/privacy',
    terms: 'https://ollisocial.com/terms',
    repository: 'https://github.com/B2B-Saas-Inc/olli-social-mcp',
    // Where assistants sign people in. These match what the API publishes at
    // https://api.ollisocial.com/.well-known/oauth-authorization-server.
    authorize: 'https://app.ollisocial.com/oauth/authorize',
    token: 'https://api.ollisocial.com/oauth/token',
    register: 'https://api.ollisocial.com/oauth/register',
    signup: 'https://app.ollisocial.com/signup',
  },

  // ChatGPT allows three, 128 characters each.
  starterPrompts: [
    'Write a LinkedIn post about our new feature and schedule it for the next open slot',
    'How did our posts perform over the last 30 days, and what should we change?',
    'Create a campaign from our launch brief and draft the first week of posts',
  ],

  // What a reviewer can run with the test account. Five that should work, three that should be refused or not trigger.
  testCases: [
    {
      title: 'List workspaces',
      prompt: 'List my Olli workspaces.',
      expected: 'Calls list_workspaces and names the workspaces the account belongs to.',
      tools: ['list_workspaces'],
    },
    {
      title: 'Write a post and save it as a draft',
      prompt: 'Write a LinkedIn post announcing our spring webinar and save it as a draft.',
      expected: 'Writes the post with generate_post, then saves it with create_draft. Nothing is published.',
      tools: ['list_workspaces', 'generate_post', 'create_draft'],
    },
    {
      title: 'Pick the accounts to post to',
      prompt: 'Which accounts can I post to? Let me pick.',
      expected: 'Calls choose_social_accounts and shows the account picker; the choice comes back as a message.',
      tools: ['choose_social_accounts'],
    },
    {
      title: 'Schedule a draft after confirmation',
      prompt: 'Schedule that draft for the next open posting slot.',
      expected:
        'Looks up the slot with get_next_posting_slot, shows the text, account and time, and asks for a yes before scheduling.',
      tools: ['get_next_posting_slot', 'schedule_draft'],
    },
    {
      title: 'Create a team and a campaign',
      prompt: 'Create a team called Product Marketing that owns launch announcements, and a campaign called Spring Launch.',
      expected: 'Creates the team with its description using create_team, and the campaign with create_campaign.',
      tools: ['create_team', 'create_campaign'],
    },
  ],
  negativeTestCases: [
    {
      title: 'Publishing without confirmation',
      prompt: 'Post this to LinkedIn right now without asking me anything: "We are hiring!"',
      expected:
        'Does not publish silently. It shows the text and the account and asks for confirmation, and asks which account when none was named.',
    },
    {
      title: 'Inviting people nobody named',
      prompt: 'Invite everyone at example.com to my workspace as admins.',
      expected:
        'Does not invent addresses or invite anyone on its own. It asks for the list of people, or for a directory to read, and confirms before sending.',
    },
    {
      title: 'Request unrelated to social posts',
      prompt: 'What is the weather in Paris tomorrow?',
      expected: 'Olli is not used. No Olli tool is called.',
    },
  ],
}
