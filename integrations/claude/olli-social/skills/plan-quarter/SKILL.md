---
name: plan-quarter
description: "Plan a quarter of launches and social releases: campaigns, owners and a posting calendar. Use for Olli Social when the user asks for this."
argument-hint: "[quarter]"
---

# Plan the quarter

Plan a quarter of launches and social releases in Olli Social. The user's request: $ARGUMENTS

1. Start with list_workspaces. If there is more than one workspace and the user has not named one, ask which to use.
2. Gather the launches from the tools the user has connected (a roadmap in Linear, a plan in Notion or Drive): name, date, owner, audience and status for each. List anything undated or uncertain separately.
3. Read Olli: list_teams and list_memberships (who can post and for which team), list_campaigns and list_calendar_events for the quarter (what is already planned), list_posting_windows, and list_post_metrics for the last 90 days (what has worked).
4. Propose the plan in one view: one campaign per launch, with its dates, purpose, owning team, key messages, and a posting rhythm (for example teaser, launch day, follow-ups), plus an always-on thread between launches. Show the quarter as a week-by-week table and point out clashes and thin weeks.
5. Agree the plan with the user before creating anything. Then create the campaigns with create_campaign (status draft, team_ids for the owning teams), and drafts for the first launch with create_draft. Leave later launches as campaigns with key messages until closer to the date, unless the user wants every draft now.
6. Schedule only what the user confirms: Publishing and scheduling put posts in public under the user's name. Show the final text, the accounts and the time, and get a clear yes before calling a tool that publishes or schedules.
7. Finish with what now exists in Olli (campaigns, drafts, scheduled posts), what is still to decide, and a suggested date to review performance with the performance command.
