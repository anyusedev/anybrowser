# Claude plugin

`integrations/claude-code/plugin` is a Claude plugin, `anybrowser`, published through Anthropic's plugin directory. Installing it gives Claude the MCP server and a setup skill in one step. The same plugin works in Claude Code, Cowork and claude.ai.

## Layout

| Path | Purpose |
| --- | --- |
| `integrations/claude-code/plugin/.claude-plugin/plugin.json` | The plugin manifest: name, version, description and the hosts the plugin reaches. |
| `integrations/claude-code/plugin/.claude-plugin/icon.png` | The 512 px listing icon. `npm run icons -w anybrowser-extension` renders it from the same drawing as the extension icons. |
| `integrations/claude-code/plugin/.mcp.json` | Starts the MCP server with `npx -y @anyusedev/anybrowser@<version>`. The version is exact because Anthropic's plugin directory rejects `@latest`. |
| `integrations/claude-code/plugin/README.md` | The listing text. The plugin directory requires a README in the plugin folder and scans it for a description of everything the plugin runs, sends and fetches. |
| `integrations/claude-code/plugin/skills/setup/SKILL.md` | The `/anybrowser:setup` skill. It checks `browser_status` and walks the user through installing the browser extension, which a plugin cannot do for them. |
| `integrations/claude-code/plugin.test.ts` | Checks that the plugin starts the server package at an exact version, that the README is long enough for the plugin directory, that the manifest has a version and an icon, and that the setup skill names the current status tool and Node.js version. |

Everything specific to one agent lives in that agent's folder under `integrations/`; see its [README](../integrations/README.md). A plugin for another agent goes in that agent's folder.

The plugin adds no tools or instructions of its own. Browser tools and the guidance on using them come from the MCP server, so every agent gets the same behaviour and the plugin does not need a release when the server changes.

## Installing

Once the plugin is listed, users add it in Claude under **Customize > Plugins > Discover**. Claude Code loads it for the same account as `anybrowser@synced` the next time it starts.

The repository is deliberately not a plugin marketplace of its own: there is no `.claude-plugin/marketplace.json`, so `/plugin marketplace add anyusedev/anybrowser` does not work. The directory is the only place the plugin is published. Claude Code users who do not want the plugin can still add the server with `claude mcp add`, as the README shows.

Someone who earlier ran `claude mcp add anybrowser` and then adds the plugin has two copies of the server. Both work and share one bridge; `claude mcp remove anybrowser` removes the manual one. A server added before the product was renamed is called `agent-browser-bridge` instead.

## Versions

The plugin has its own version in `plugin.json`, separate from the extension and the npm package. Claude only offers an update when that version changes, so raise it in every pull request that changes a file under `integrations/claude-code/plugin`. `.mcp.json` names an exact server version, which must already be published on npm. Server releases do not need a plugin release: the version in `.mcp.json` is only where the server starts, and the running server moves itself to the newest release as `docs/updates.md` describes. Raise the version in `.mcp.json` now and then, after the npm release is out, so new sessions start closer to the current server.

## Checking a change

```bash
claude plugin validate integrations/claude-code/plugin --strict
```

This also runs a subset of the plugin directory's checks, such as the icon size and the declared hosts. It prints advice to add a marketplace install line to the plugin README; that does not apply, because the plugin is not published through a marketplace. To try the plugin without installing it:

```bash
claude --plugin-dir integrations/claude-code/plugin
```

## Publishing

The directory is the catalog in claude.ai under **Customize > Plugins > Discover**. A plugin added there also loads in Claude Code for the same account, as `anybrowser@synced`.

Submit through the developer portal at https://claude.ai/directory/manage. It needs a paid claude.ai plan and a GitHub account connected to claude.ai with push access to this repository. On the Source step enter:

| Field | Value |
| --- | --- |
| Repository | `anyusedev/anybrowser` |
| Plugin path | `integrations/claude-code/plugin` |
| Branch or tag | Leave empty to follow `main` |

The repository and plugin path cannot be changed after submitting. The portal also asks data-handling questions, a contact email and compliance acknowledgements. The full steps are at https://claude.com/docs/plugins/submit and the checks are listed at https://claude.com/docs/plugins/pre-submission-checklist.

The directory reads and scans only `integrations/claude-code/plugin`. After listing, it picks up each commit on `main` that changes that folder, validates and scans it, and by default holds it until an Anthropic reviewer publishes it. The listing keeps serving the last published version meanwhile.

Points the directory checks that shape this plugin:

- A launcher such as `npx` must name an exact package version. `@latest` is rejected, and a plugin that uses a launcher is held for a reviewer even when pinned.
- The plugin folder needs its own README of at least 40 words outside code blocks, and it should describe everything the plugin runs, sends and fetches. Keep the "What it runs, sends and fetches" section of `integrations/claude-code/plugin/README.md` true, including the server's self-update.
- `network.hosts` in `plugin.json` declares `registry.npmjs.org`, which `npx` and the server's update check contact. The server otherwise only listens on `127.0.0.1`. Update the list if the server starts reaching another host.
- The listing icon is taken from `icon.png` the first time the plugin is submitted and cannot be changed by editing the file afterwards.

### Anthropic's marketplaces for Claude Code

These are separate from the directory.

`claude-plugins-official`, the marketplace Claude Code adds by default, does not take submissions through the portal; a listing there goes through an Anthropic partner contact. `claude-community` (`anthropics/claude-plugins-community`) holds third-party plugins that authors submitted to Anthropic. The documentation does not say whether a portal submission is added to it.
