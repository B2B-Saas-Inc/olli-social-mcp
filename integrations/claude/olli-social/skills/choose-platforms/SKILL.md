---
name: choose-platforms
description: "Pick which connected social accounts in a workspace to post to. Use for Olli Social when the user asks for this."
argument-hint: "[workspace]"
---

# Choose platforms

Help the user choose which connected social accounts to use in Olli Social. The user's request: $ARGUMENTS

1. Start with list_workspaces. If there is more than one workspace and the user has not named one, ask which to use.
2. Call choose_social_accounts. Where the assistant can show it, the user ticks accounts in a picker; otherwise list the accounts grouped by network and ask.
3. Repeat the choice back by network and account name, and use those social_account_ids for the posts that follow in this conversation.
4. If an account needs reconnecting, or a network the user wants is missing, say that it is connected in Olli under Settings, Integrations. Accounts cannot be connected from here.
