# anybrowser

The MCP server that lets Claude Code, Claude Desktop, Cursor, VS Code and other MCP clients use the browser you already have open, with your existing tabs and signed-in sessions.

It needs Node.js 20 or later, and the anybrowser extension in your browser. [Add the extension from the Chrome Web Store](https://chromewebstore.google.com/detail/anybrowser/kmhcfgambmbglmgdjmdlkhcfkfpkddgb), or see the [project README](https://github.com/anyusedev/anybrowser#install) for Safari and Firefox. Agents can start from <https://anyuse.dev/anybrowser/llms.txt>.

## Connect your agent

Run this in a terminal and pick your agents from the list. It knows Claude Code, Claude Desktop, Codex, Cursor, VS Code, OpenCode, Hermes Agent, OpenClaw, Pi, Google Antigravity, Cline, Kilo Code, Qwen Code, Kimi Code and Gemini CLI:

```bash
npx -y @anyusedev/anybrowser@latest install
```

An agent can run it for itself by naming itself, such as `install codex`. It only adds an entry to the agent's own MCP configuration. See [what it changes](https://github.com/anyusedev/anybrowser/blob/main/docs/install-command.md).

To add the server to Claude Code by hand, run:

```bash
claude mcp add anybrowser -- npx -y @anyusedev/anybrowser@latest
```

For another MCP client, add this to its MCP configuration and restart the client:

```json
{
  "mcpServers": {
    "anybrowser": {
      "command": "npx",
      "args": ["-y", "@anyusedev/anybrowser@latest"]
    }
  }
}
```

The server listens on `127.0.0.1` only and sends no analytics. It [updates itself](https://github.com/anyusedev/anybrowser/blob/main/docs/updates.md) while it runs.

## Package names

`@anyusedev/anybrowser` and `agent-browser-bridge-mcp` are the same server. The second is the name it had while the product was called Agent Browser Bridge, and it still gets every release.

Source code, documentation and the [privacy policy](https://github.com/anyusedev/anybrowser/blob/main/PRIVACY.md) are at https://github.com/anyusedev/anybrowser. Licensed under AGPL-3.0-only.
