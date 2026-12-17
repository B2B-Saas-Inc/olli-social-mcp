---
name: new-post
description: "Write a post, choose the accounts it goes to, and publish, schedule or save it as a draft. Use for Olli Social when the user asks for this."
argument-hint: "[topic]"
---

# New post

Create a social post in Olli Social. The user's request: $ARGUMENTS

1. Start with list_workspaces. If there is more than one workspace and the user has not named one, ask which to use.
2. If the user gave a topic rather than finished text, write the post with generate_post (it applies the workspace's brand voice and block list). If they gave text, keep their words; offer improve_content only if they ask.
3. Choose where it goes with choose_social_accounts unless the user already named the accounts. Never pick accounts for them.
4. If the post goes to more than one network, offer a version per network (the versions argument of create_social_post) where length or tone should differ.
5. Ask whether to publish now, schedule (a time, or the next open posting slot from get_next_posting_slot), or save as a draft (create_draft).
6. Publishing and scheduling put posts in public under the user's name. Show the final text, the accounts and the time, and get a clear yes before calling a tool that publishes or schedules.
7. Call create_social_post, or create_draft. Report what was created, with times in the workspace's time zone, and pass on any warning in meta.warnings.
