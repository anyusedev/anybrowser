# Integrations

One folder per agent, holding everything that is specific to it. What agents have in common, such as the command that starts the server, is in `launch.ts`.

Agents are grouped by how the server is added to them. Agents in a group share one implementation in `install/`, and each `install.ts` only states what differs.

## JSON settings file

`settingsFileAgent` in `install/settingsFile.ts` adds the entry. The agent states its file, and anything that differs from the usual `mcpServers` list with a `command` and `args`.

| Folder | Agent | File | Differs in | Also there |
| --- | --- | --- | --- | --- |
| `antigravity/` | Google Antigravity | `~/.gemini/config/mcp_config.json` | | |
| `claude-desktop/` | Claude Desktop | `claude_desktop_config.json` | Counts as set up when our extension is installed | `bundle/`, which builds the [Claude Desktop extension](../docs/claude-desktop-extension.md) |
| `cline/` | Cline in editors and its CLI | `~/.cline/data/settings/cline_mcp_settings.json` | | |
| `cursor/` | Cursor, called Grok Build since late 2026 | `~/.cursor/mcp.json` | | The install link on the setup page |
| `gemini-cli/` | Gemini CLI | `~/.gemini/settings.json` | | |
| `kilo/` | Kilo Code | `~/.config/kilo/kilo.jsonc` | `openCodeFamilyAgent` | |
| `kimi/` | Kimi Code | `~/.kimi-code/mcp.json` | | |
| `openclaw/` | OpenClaw | `~/.openclaw/openclaw.json` | Lists servers under `mcp.servers` | |
| `opencode/` | OpenCode | `~/.config/opencode/opencode.jsonc` | `openCodeFamilyAgent` | |
| `pi/` | Pi | `~/.pi/agent/mcp.json` | | |
| `qwen/` | Qwen Code | `~/.qwen/settings.json` | | |
| `vscode/` | VS Code and GitHub Copilot CLI | `~/.copilot/mcp-config.json` | Needs `type` and `tools` | The install link on the setup page |

Kilo Code is a fork of OpenCode. Both list servers under `mcp`, with the command and its arguments in one array, so `openCodeFamilyAgent` in `install/openCodeFamily.ts` covers them.

## Text settings file

`settingsFileAgent` again, with another `format` from `install/formats/`.

| Folder | Agent | File | Format |
| --- | --- | --- | --- |
| `codex/` | Codex CLI, IDE extension and desktop app | `~/.codex/config.toml` | `toml` |
| `hermes/` | Hermes Agent | `~/.hermes/config.yaml` | `yaml` |

## Its own command

| Folder | Agent | Command | Also there |
| --- | --- | --- | --- |
| `claude-code/` | Claude Code | `claude mcp add`, or `~/.claude.json` as a JSON settings file when that command is missing | The `claude mcp add` command on the setup page, and `plugin/`, the [Claude plugin](../docs/claude-plugin.md) |

Several other agents have such a command too. They are set up through their file instead, because that also works when only their app or editor extension is installed, and because some of those commands ask questions or start the server first.

## Plugin for several agents

`agent-plugin/anybrowser/` is a plugin in a format that several agents read, for their stores. See [docs/agent-plugin.md](../docs/agent-plugin.md).

## Files

- `install.ts` says how the [install command](../docs/install-command.md) finds the agent and adds the server to it. It is bundled into the npm package.
- `setup.ts` holds the commands and links the extension's setup page shows. It is bundled into the extension, so it must not use Node.js.
- `install/` holds the install command itself and the code its agents share.

## Adding an agent

1. Create its folder with an `install.ts` that exports an `Agent`. Use `settingsFileAgent` if it keeps its servers in a settings file.
2. Add it to `agents` in `install/command.ts`. Its `id` is the folder's name.
3. Cover it in `install/agents.test.ts`, and add it to its group above and in [docs/install-command.md](../docs/install-command.md).
4. If it runs without an account, or has a command that checks its MCP servers without one, add it to `e2e/agents/`, which [installs into the real agent](../docs/testing.md#real-agents).
