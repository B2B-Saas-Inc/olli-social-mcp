---
name: analyze
description: "Score a draft or published post and suggest concrete improvements before it goes out. Use for Olli Social when the user asks for this."
argument-hint: "[post]"
---

# Analyze a post

Analyze social content with Olli Social. The user's request: $ARGUMENTS

1. Start with list_workspaces. If there is more than one workspace and the user has not named one, ask which to use.
2. Find the text: use what the user pasted, or find the draft with list_drafts and get_draft.
3. Call analyze_content. Report the score, the strengths and the suggestions in plain words.
4. Offer one improved version with improve_content, and hashtags with suggest_hashtags if the network uses them. Show a before and after.
5. Change nothing in Olli unless the user asks. If they want to keep the new version, update the draft with update_draft.
