---
name: setup-teams
description: "Create teams with context, sort coworkers into them from a directory or Slack, and send invitations. Use for Olli Social when the user asks for this."
argument-hint: "[source]"
---

# Set up teams

Set up teams and people in Olli Social from another tool. The user's request: $ARGUMENTS

1. Start with list_workspaces. If there is more than one workspace and the user has not named one, ask which to use. Changing teams and inviting people needs workspace admin.
2. Find the people with the tools the user has connected: a company directory such as Google Workspace, Slack members and channels, an HR tool, or a spreadsheet. Collect name, work email and whatever says which team they are in (department, title, channel membership). If no such tool is connected, ask the user to connect one or paste a list.
3. Read what exists: list_teams, list_memberships and list_invitations, so nobody is invited twice.
4. Propose the teams. For each: a name, a description of what the team does, and metadata that will help later planning (department, region, products, audience, the source group it came from). Sort people into teams, and list separately anyone you could not place.
5. Show the whole plan as a table: person, email, role (member unless told otherwise), teams. State how many invitation emails will be sent and that each pending invitation holds a seat on the plan (get_billing shows the seats). Get a clear yes. Never invite someone the user has not seen in that table.
6. Create the teams with create_team, add existing members with add_team_member, and invite everyone else with invite_members, passing each person's team_ids so they join their teams when they accept.
7. Report who was invited, who was already a member, and anyone the API refused, with its reason.
