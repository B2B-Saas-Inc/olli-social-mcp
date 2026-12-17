---
name: campaign-from-context
description: "Turn a launch brief from another tool (Linear, Notion, Drive, Slack) into an Olli campaign with posts. Use for Olli Social when the user asks for this."
argument-hint: "[source]"
---

# Campaign from context

Create an Olli Social campaign from context that lives in another tool. The user's request: $ARGUMENTS

1. Gather the context with the tools the user has connected: for example the project, its milestones, documents and target date in Linear; a brief in Notion or Google Drive; a launch thread in Slack. Read it; do not ask the user to paste what a connected tool can give you. If the source they named is not connected, say so and ask them to connect it or paste the brief.
2. Start with list_workspaces. If there is more than one workspace and the user has not named one, ask which to use.
3. Read what Olli already knows: get_workspace (brand voice), list_products, list_icps, list_industries, list_teams, and list_campaigns to avoid a duplicate.
4. Propose the campaign before creating anything: title, purpose (awareness, conversion, engagement or nurture), start and end dates taken from the launch date, platforms, three to five key messages (messaging_snippets) drawn from the source, and the products, audiences and teams it should link to. Say which facts came from the source, and flag anything you had to assume.
5. After the user agrees, call create_campaign with status draft unless they ask for active. Create a missing product or ICP only if they agree.
6. Offer a first set of posts: campaign_generate for ideas, then drafts with create_draft linked by campaign_id, spread across before, on and after launch day. Schedule or publish only through the same confirmation as any post: Publishing and scheduling put posts in public under the user's name. Show the final text, the accounts and the time, and get a clear yes before calling a tool that publishes or schedules.
7. Keep confidential details out of posts. A launch brief often holds internal dates, names and numbers: use only what the user confirms is public.
