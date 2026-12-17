# Gallery packages for Claude and ChatGPT

This folder holds what you submit to each assistant's gallery, and the script that builds it.

| Path | What it is |
| --- | --- |
| `claude/olli-social/` | The Claude plugin: manifest, connection to the hosted server, eight commands as skills, icon |
| `chatgpt/olli-social/` | The ChatGPT plugin: the same, in ChatGPT's layout, plus `chatgpt-app-submission.json` |
| `dist/olli-social-claude-plugin.zip`, `dist/olli-social-chatgpt-plugin.zip` | The two folders, zipped |
| `LISTING.md` | The text the submission forms ask for: names, descriptions, URLs, test cases |
| `assets/` | Icon (512, 256, 64 px), logo source, screenshots of the account picker |
| `listing.mjs` | The one place names, descriptions and addresses are written |
| `build.mjs` | `npm run package` rebuilds everything above from `listing.mjs` and the server's command and tool lists |

Do not edit the generated folders by hand. Change `listing.mjs` or `src/prompts.ts` and run `npm run package`.

## Before you submit either one

Both galleries review a live server, so these come first.

1. **Ship the Olli API changes** (the `olli-social-app` repository): run the two migrations and deploy. Set `API_PUBLIC_URL=https://api.ollisocial.com` on the API if it is not the address Rails already sees. Check `https://api.ollisocial.com/.well-known/oauth-authorization-server` answers.
2. **Deploy the hosted server**: `fly launch --no-deploy --copy-config` once, then `fly deploy`, from the root of this repository. Point `mcp.ollisocial.com` at it (`fly certs add mcp.ollisocial.com`, then the DNS record Fly names). Check `https://mcp.ollisocial.com/health` answers `200`.
3. **Try it yourself**: in Claude, Settings, Connectors, Add custom connector, `https://mcp.ollisocial.com/mcp`. Sign in, approve, and ask it to list your workspaces.
4. **Confirm the addresses in `listing.mjs`**. The privacy and terms addresses (`https://ollisocial.com/privacy`, `https://ollisocial.com/terms`) are assumed. Both galleries reject a listing whose links do not load. The copyright holder in `LICENSE` is "Olli Social"; change `developer` if the legal name differs.
5. **Make a test account** for reviewers: a workspace on a Team plan with at least one connected social account that is safe to post to, and some published posts so analytics has data. Both forms ask for its sign-in details.

## Claude

Submit at `claude.ai/directory/manage`. There are two listings, and you want both.

**Connector** (the MCP server on its own):

- Choose "MCP connector" and give the server URL from `LISTING.md`.
- Paste the name, one-liner, description, categories and links from `LISTING.md`.
- Upload `assets/icon-512.png` and `assets/screenshot-account-picker-1200.png`.
- Give the test account.

**Plugin** (the connector plus the commands):

- Choose "Plugin bundle" and give this repository, with the folder `integrations/claude/olli-social`. The repository must be public, which it is.
- `claude plugin validate integrations/claude/olli-social --strict` passes. Run it again after any change.

People can also install the plugin straight from this repository, without waiting for review:

```
/plugin install olli-social --marketplace B2B-Saas-Inc/olli-social-mcp
```

Once the listing is live, set `VITE_CLAUDE_PLUGIN_URL` in the app to its address, so "Add from a plugin gallery" opens it directly.

## ChatGPT

OpenAI's developer pages could not be read while this was built, so the ChatGPT package follows what its public examples and third-party write-ups show. **Check the manifest field names and the image sizes against OpenAI's current submission guide before you upload.** If a field differs, fix it in `build.mjs` and rebuild.

- Submit at `platform.openai.com`, in the apps and plugins section, from a verified publisher account.
- Upload `dist/olli-social-chatgpt-plugin.zip`, or give the server URL and paste the fields from `LISTING.md`, whichever the form asks for.
- The form gives you a domain verification token. Set it on the hosted server and redeploy: `fly secrets set OPENAI_APPS_CHALLENGE=<token>`. It is served at `https://mcp.ollisocial.com/.well-known/openai-apps-challenge`.
- Paste the five test cases and three negative test cases from `LISTING.md`. The per-tool hints and their justifications are in `chatgpt-app-submission.json`.
- Record a short demo (write a post, pick accounts, schedule it) and give its link. This cannot be made before the server is live.
- Give the test account.

Once the listing is live, set `VITE_CHATGPT_PLUGIN_URL` in the app.

## What is not here

- **Screenshots taken inside Claude and ChatGPT.** The two in `assets/` show the real account picker with sample accounts, outside any assistant. Take in-assistant ones after the server is live if a reviewer asks; ChatGPT wants 706 px wide, Claude at least 1000 px.
- **A desktop extension (`.mcpb`).** Claude's directory no longer takes them, and the hosted server needs no install.
