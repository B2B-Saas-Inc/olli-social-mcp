---
name: comment-to-dm
description: "Send a private message with your link to people who comment a keyword on Facebook or Instagram, and check the results. Use for Olli Social when the user asks for this."
argument-hint: "[campaign]"
---

# Comment to DM

Set up or check a Comment to DM campaign in Olli Social. The user's request: $ARGUMENTS

1. Start with list_workspaces. If there is more than one workspace and the user has not named one, ask which to use. Changing campaigns needs workspace admin; members can read them.
2. Call list_comment_campaigns to find the one the user means, or to avoid a duplicate. If they only want results, go to step 9.
3. Pick the account with list_social_accounts: a Facebook Page or an Instagram professional account. Ask which; never pick it for them.
4. Ask whether it covers every post or one. For one, call list_comment_campaign_posts and pass the chosen post's id, title and url as post_external_id, post_title and post_url.
5. Agree the keywords, the link and the message, and optionally a public reply under the comment. Only the public reply accepts spintax such as {Sent|Just sent it}!; private messages are sent as written.
6. Agree what to ask for, if anything, and be honest about what Olli can check. It sees the comment and the person's reply. It can check a follow on Instagram only, after they reply. Likes, shares and sends to a friend can only be asked for, never checked. The link is never withheld, so do not promise or write that it depends on any of these. Olli adds the request to the message itself.
7. Call create_comment_campaign. It is created off. Read problems in the result. If one mentions Meta approval or reconnecting an account, tell the user plainly and stop: you cannot fix it from here. Fix any other with update_comment_campaign.
8. Show the user exactly what will be sent: the account, the post, the keywords, the public reply, each private message with the link, and what is asked for. Say that turning it on sends real private messages to members of the public in the company's name. Call enable_comment_campaign only after an explicit yes.
9. Read results with get_comment_campaign (commented, delivered, waiting, failed) and list_comment_campaign_contacts. Report failures with their errors, and never say someone liked, shared or sent a post. To stop a campaign, use disable_comment_campaign; deleting it also removes the people list, and anyone waiting will not get the link.
