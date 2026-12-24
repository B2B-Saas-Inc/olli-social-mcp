# Olli Social for Claude

Write, schedule and publish social posts, run campaigns, and set up your team in Olli Social, from your assistant.

Olli Social is where a marketing team plans and publishes its social posts. This connects your assistant to your Olli workspace, so you can do that work in conversation.

What you can do:
- Write a post in your brand voice, choose the accounts it goes to, and publish it, schedule it or save it as a draft.
- Schedule a batch of posts across the calendar, using your workspace's posting windows and open slots.
- Score a draft before it goes out, and report how posts and campaigns performed.
- Turn a launch brief from another tool, such as a Linear project or a Notion page, into a campaign with posts.
- Create teams with context about what each one does, sort your coworkers into them from Google Workspace or Slack, and invite them.
- Plan a whole quarter of launches and social releases.
- Set up Comment to DM campaigns, which send your link privately to people who comment a keyword.

The assistant acts as you, with your role in each workspace. It shows you the text, the accounts and the time, and asks before it publishes, schedules, invites anyone or turns on private messages. You sign in to Olli when you connect, and you can disconnect at any time in Olli under "Connect with an agent". Besides publishing and inviting, it can delete records in your workspace and change who has access to it; the README lists everything.

You need an Olli Social account on a Team or Custom plan.

## Install

In Claude Code:

```
/plugin install olli-social --marketplace B2B-Saas-Inc/olli-social-mcp
```

## What it can do in your name

The plugin's server acts as you, with your role in each workspace, and can do no more than you can in Olli. Its tools can:

- **Publish and schedule.** Publish a post to your connected LinkedIn, X, Facebook, Instagram, Threads, Bluesky and YouTube accounts, schedule one for later, and approve a held draft so it goes out.
- **Send.** Send workspace invitations by email, reply in your LinkedIn conversations, and open or reply to a support ticket with Olli. Turn on a Comment to DM campaign, which sends private messages to people who comment on your posts.
- **Create and change.** Create and edit drafts, campaigns, calendar entries, teams, automations, Comment to DM campaigns, assets, brand settings and workspace settings.
- **Delete.** Delete drafts, campaigns, calendar entries, teams, assets, automations, Comment to DM campaigns, feeds, templates and similar records in your workspace.
- **Change access.** Invite and remove members, change a member's role, create and delete API keys, disconnect a social account, and replace an automation's signing secret.
- **Read.** Read your workspace: posts and their numbers, campaigns, the calendar, teams and members, settings, and your plan and invoices.

Tools that publish, send, delete or change access are marked as such, so your assistant asks you before it runs them. It cannot make payments or change your plan. It does not rank or score your coworkers, and it does not follow other people or the visitors to your website.

## Commands

| Command | What it does |
| --- | --- |
| `/olli-social:new-post` | Write a post, choose the accounts it goes to, and publish, schedule or save it as a draft. |
| `/olli-social:schedule-posts` | Plan several posts across the calendar, using the workspace posting windows and open slots. |
| `/olli-social:analyze` | Score a draft or published post and suggest concrete improvements before it goes out. |
| `/olli-social:performance` | Report how posts and campaigns performed over a period, with what to do next. |
| `/olli-social:comment-to-dm` | Send a private message with your link to people who comment a keyword on Facebook or Instagram, and check the results. |
| `/olli-social:choose-platforms` | Pick which connected social accounts in a workspace to post to. |
| `/olli-social:campaign-from-context` | Turn a launch brief from another tool (Linear, Notion, Drive, Slack) into an Olli campaign with posts. |
| `/olli-social:setup-teams` | Create teams with context, sort coworkers into them from a directory or Slack, and send invitations. |
| `/olli-social:plan-quarter` | Plan a quarter of launches and social releases: campaigns, owners and a posting calendar. |

You can also just ask in your own words; the commands are shortcuts.

## Connecting

The plugin connects to Olli's hosted MCP server at `https://mcp.ollisocial.com/mcp`. The first time you use it, Claude sends you to Olli to sign in and approve access. There is no key to copy. Disconnect at any time in Olli under "Connect with an agent".

## Help

- Documentation: https://ollisocial.com/docs
- Support: support@ollisocial.com
- Privacy: https://ollisocial.com/privacy
- Terms: https://ollisocial.com/terms
