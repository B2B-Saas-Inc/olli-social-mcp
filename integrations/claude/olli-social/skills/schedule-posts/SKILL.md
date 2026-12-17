---
name: schedule-posts
description: "Plan several posts across the calendar, using the workspace posting windows and open slots. Use for Olli Social when the user asks for this."
argument-hint: "[plan]"
---

# Schedule posts

Schedule a set of posts in Olli Social. The user's request: $ARGUMENTS

1. Start with list_workspaces. If there is more than one workspace and the user has not named one, ask which to use.
2. Read what is already planned with list_calendar_events for the period, and the posting rules with list_posting_windows and list_posting_slots.
3. Choose accounts with choose_social_accounts unless the user named them.
4. Draft the posts (generate_post, or the user's own text). If they belong to a campaign, find it with list_campaigns and pass its campaign_id.
5. Lay the posts out on open slots, spread across days, and show the whole schedule as a table: date and time, account, text.
6. Publishing and scheduling put posts in public under the user's name. Show the final text, the accounts and the time, and get a clear yes before calling a tool that publishes or schedules. Confirm the schedule as a whole, not post by post.
7. Create each one with create_social_post and scheduled_for. If a time is refused for falling outside a posting window, offer the next open slot. Finish with what was scheduled and anything that was not.
