# Shared agent plugin

`integrations/agent-plugin/anybrowser/` is one plugin for the stores of several agents. It follows [Agent Plugins 1.0](https://agent-plugins.org/specification), a format that GitHub Copilot, OpenClaw, Qwen Code, Grok Build and Hermes Agent read. It is not in any store yet. Claude has its own plugin, described in [claude-plugin.md](claude-plugin.md).

| File | Holds |
| --- | --- |
| `plugin.json` | The name, version and description. The format allows no other top-level fields than the ones in its schema |
| `mcp.json` | The command that starts the server |
| `skills/setup/SKILL.md` | The same setup help as in the Claude plugin, without Claude's own commands |
| `plugin.yaml` | The name, version and description again, because Hermes Agent's catalog asks for this file |
| `README.md` | What the plugin runs, sends and fetches. Stores review it, so keep it true |
| `LICENSE` | A copy of the repository's licence, because some stores take only this folder |

## Versions

`mcp.json` names an exact server version and passes `--no-update`, which [turns off the server's own updates](updates.md#turning-updates-off). Stores review one version, and some refuse plugins that replace their own code.

These users therefore get a new server only when the plugin is updated in the store. For each server release, after it is on npm:

1. raise the version in `mcp.json`,
2. raise the version in `plugin.json` and `plugin.yaml`,
3. update the listing in each store.

Do not fall more than three server releases behind, because the extension only [stays compatible with the last three](compatibility.md). When the extension no longer fits an old server, the agent is told to ask the user to update the plugin.

0.9.0 is the first server that knows `--no-update`. Older ones ignore it and keep updating themselves. Do not submit the plugin before the version in `mcp.json` is on npm.

## Checking a change

`integrations/agent-plugin/plugin.test.ts` checks the files. `npm run test:e2e:agents` [installs the plugin](testing.md#the-shared-plugin) in the real GitHub Copilot CLI, OpenClaw and Qwen Code.

Not tried yet:

- **Hermes Agent:** the version on PyPI, 0.19.0, cannot load this format. Run `hermes plugins validate` with a newer one before submitting.
- **Grok Build:** it needs an account.

Google Antigravity accepts the files but starts the server only while its `enable-agent-plugins-spec` setting is on.
