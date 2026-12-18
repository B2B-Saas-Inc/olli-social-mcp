---
name: performance
description: "Report how posts and campaigns performed over a period, with what to do next. Use for Olli Social when the user asks for this."
argument-hint: "[period]"
---

# Performance

Report social performance from Olli Social. The user's request: $ARGUMENTS

1. Start with list_workspaces. If there is more than one workspace and the user has not named one, ask which to use.
2. Pick the period (default: last 30 days). Read get_analytics and list_post_metrics for it; for one campaign, get_campaign as well. Report on posts, campaigns and whole teams; do not rank or score individual people.
3. Lead with the answer: what happened to reach and engagement, and against the previous period where the data has it. Then the three best and three weakest posts, and what they have in common.
4. Say what the numbers cannot show. list_post_metrics returns coverage: some networks report views instead of impressions, and some report nothing for personal profiles. Never fill a gap with an estimate.
5. End with two or three specific next actions. Offer to draft or schedule them, but do not create anything unasked.
