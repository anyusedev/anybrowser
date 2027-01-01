# Install command

`npx -y @anyusedev/anybrowser@latest install` adds the MCP server to the agents on this computer. It only writes the entry that starts the server with `npx`, the same one the README shows. It installs no program, so updates work as [updates.md](updates.md) describes.

| Command | What it does |
| --- | --- |
| `install` | Lists the agents it finds and asks which to set up |
| `install codex cursor` | Sets up the named agents without asking |
| `install --all` | Sets up every agent it finds without asking |
| `install --help` | Lists the agents it knows |

An agent can run it for itself by naming itself. When nobody can answer a question, because there is no terminal or because an agent runs the command, `install` without names changes nothing. It prints the agents it found and the command to run, and exits with code 1.

## What it changes

Agents that are set up the same way are listed together.

### JSON settings file

| Agent | Name | File |
| --- | --- | --- |
| Claude Desktop | `claude-desktop` | `claude_desktop_config.json` in `~/Library/Application Support/Claude` (macOS), `%APPDATA%\Claude` or the Microsoft Store app's folder (Windows), or `~/.config/Claude` (Linux) |
| Cline | `cline` | `~/.cline/data/settings/cline_mcp_settings.json`, or where `CLINE_MCP_SETTINGS_PATH`, `CLINE_DATA_DIR` or `CLINE_DIR` points |
| Cursor | `cursor` | `~/.cursor/mcp.json` |
| Gemini CLI | `gemini-cli` | `~/.gemini/settings.json`, or the same path in `GEMINI_CLI_HOME` |
| Google Antigravity | `antigravity` | `~/.gemini/config/mcp_config.json` |
| Kilo Code | `kilo` | `kilo.jsonc` in `~/.config/kilo`, or the settings file that is already there |
| Kimi Code | `kimi` | `~/.kimi-code/mcp.json`, or the folder in `KIMI_CODE_HOME` |
| OpenClaw | `openclaw` | `~/.openclaw/openclaw.json`, or where `OPENCLAW_CONFIG_PATH`, `OPENCLAW_STATE_DIR` or `OPENCLAW_HOME` points |
| OpenCode | `opencode` | `opencode.jsonc` in `~/.config/opencode`, or the settings file that is already there |
| Pi | `pi` | `~/.pi/agent/mcp.json`, or the folder in `PI_CODING_AGENT_DIR` |
| Qwen Code | `qwen` | `~/.qwen/settings.json`, or the folder in `QWEN_HOME` |
| VS Code and Copilot CLI | `vscode` | `~/.copilot/mcp-config.json`, or the folder in `COPILOT_HOME` |

### Text settings file

| Agent | Name | File |
| --- | --- | --- |
| Codex | `codex` | `~/.codex/config.toml`, or the folder in `CODEX_HOME` |
| Hermes Agent | `hermes` | `~/.hermes/config.yaml`, `%LOCALAPPDATA%\hermes\config.yaml` on Windows, or the folder in `HERMES_HOME` |

### Its own command

| Agent | Name | File |
| --- | --- | --- |
| Claude Code | `claude-code` | `~/.claude.json`, for every project. It runs `claude mcp add --scope user`, or edits the file when there is no `claude` command, as with the Claude desktop app alone |

### How a file is changed

It adds one entry and leaves the rest of the file as it was, including comments and formatting.

- **Already set up.** An entry that starts `@anyusedev/anybrowser` or `agent-browser-bridge-mcp` counts, whatever it is called, and is left as it is. An entry from before the rename keeps working and keeps updating, and renaming it would reset the permissions the user gave its tools. Claude Desktop also counts as set up when the [Claude Desktop extension](claude-desktop-extension.md) is installed.
- **Name taken.** A different server called `anybrowser` is never replaced. The command reports it and exits with code 1.
- **Unreadable file.** A file that does not parse, or that lists its servers in a form the command cannot extend, is left alone. The command checks the changed text before it saves it, and otherwise prints the entry to add by hand. OpenClaw accepts JSON5, so a file that uses more of it than comments and trailing commas is one of these.

`npx` can take a while when it downloads a new release. Codex gives a server 10 seconds to start by default, and OpenClaw, OpenCode and Kilo Code 5 seconds, so their entries allow 60.

VS Code reads `~/.copilot/mcp-config.json` for its Copilot sessions, in the Chat view and the Agents window. It also has a profile `mcp.json`, which its documentation now calls deprecated. An entry there is not detected, so a user who added the server through the setup page's VS Code link can end up with two. Both work and share one bridge.

Claude Desktop needs to find `npx`. If it cannot, use the Claude Desktop extension, which brings its own Node.js.

The code is in [`integrations/`](../integrations/README.md). The [end-to-end tests](testing.md#real-agents) run the command, then start the real agents and call a browser tool.
