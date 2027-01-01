# Names

The product is called **anybrowser**, in lower case everywhere, including at the start of a sentence. It is not translated. It was called Agent Browser Bridge up to version 0.7.0, and the repository was `lx223/agent-bridge-browser-extension`.

Some identifiers still use the old name, because released versions, user settings or outside services depend on them:

| Name | Where | Why it stays |
| --- | --- | --- |
| `agent-browser-bridge-mcp` | Second name of the npm package `@anyusedev/anybrowser` | Agents already set up start it by this name, and launchers up to 0.7.0 check it for updates. Each release is published under both names |
| `agent-browser-bridge.mcpb` | GitHub release file | The setup page of released extensions links to it under `releases/latest` |
| `AGENT_BROWSER_BRIDGE_*` | Environment variables | A launcher from an older release passes them to a newer worker, and users may have set the port |
| `agent-browser-bridge-reconnect` | Alarm in the extension | Chrome keeps alarms across updates, so a new name would leave the old alarm running |
| `agent-browser-bridge`, `agent-browser-bridge-extension`, `agent-browser-bridge-site` | `app` and `$lib` in PostHog events | Dashboards filter on them |
| `dev.agentbrowserbridge.app` | Safari app and extension bundle identifiers | Registered with Apple |

Agents that were set up before the rename list the MCP server as `agent-browser-bridge`. New setups call it `anybrowser`. If a user ends up with both, both work and share one bridge.

The server calls the extension by both names in messages that reach people with an older extension, through `EXTENSION_LABEL` in `packages/protocol/src/constants.ts`.
