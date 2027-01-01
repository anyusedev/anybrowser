# Integrations

One folder per agent, holding everything that is specific to it. What agents have in common, such as the command that starts the server, is in `launch.ts`.

| Folder | Agent | `install.ts` changes | Also there |
| --- | --- | --- | --- |
| `claude-code/` | Claude Code | The user scope of `~/.claude.json`, through `claude mcp add` when that command exists | The `claude mcp add` command on the setup page, and `plugin/`, the [Claude plugin](../docs/claude-plugin.md) |
| `claude-desktop/` | Claude Desktop | `claude_desktop_config.json` | `bundle/`, which builds the [Claude Desktop extension](../docs/claude-desktop-extension.md) |
| `codex/` | Codex CLI, IDE extension and desktop app | `~/.codex/config.toml` | |
| `cursor/` | Cursor, called Grok Build since late 2026 | `~/.cursor/mcp.json` | The install link on the setup page |
| `vscode/` | VS Code and GitHub Copilot CLI | `~/.copilot/mcp-config.json` | The install link on the setup page |

- `install.ts` says how the [install command](../docs/install-command.md) finds the agent and adds the server to it. It is bundled into the npm package.
- `setup.ts` holds the commands and links the extension's setup page shows. It is bundled into the extension, so it must not use Node.js.
- `install/` holds the install command itself and the code its agents share.

## Adding an agent

1. Create its folder with an `install.ts` that exports an `Agent`. For an agent with a JSON file that lists servers under `mcpServers`, `addToJsonConfig` does the work.
2. Add it to `agents` in `install/command.ts`. Its `id` is the folder's name.
3. Cover it in `install/agents.test.ts`, and add it to the table above and to [docs/install-command.md](../docs/install-command.md).
