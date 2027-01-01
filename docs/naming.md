# Names

The product is called **anybrowser**, in lower case everywhere, including at the start of a sentence. It is not translated. It was called Agent Browser Bridge up to version 0.7.0, and the repository was `lx223/agent-bridge-browser-extension`.

Some identifiers still use the old name, because released versions, user settings or outside services depend on them:

| Name | Where | Why it stays |
| --- | --- | --- |
| `agent-browser-bridge-mcp` | Second name of the npm package `@anyusedev/anybrowser` | Agents already set up start it by this name, and launchers up to 0.7.0 check it for updates. Each release is published under both names |
| `agent-browser-bridge.mcpb` | GitHub release file | The setup page of released extensions links to it under `releases/latest` |
| `AGENT_BROWSER_BRIDGE_*` | Environment variables | A launcher from an older release passes them to a newer worker, and users may have set the port |
| `agent-browser-bridge-reconnect` | Alarm in the extension | Chrome keeps alarms across updates, so a new name would leave the old alarm running |
| `dev.agentbrowserbridge.app` | Safari app and extension bundle identifiers | Registered with Apple |

On the Mac App Store the app is listed as **anybrowser: empower your agent**, because another app already has the name `anybrowser` there.

Agents that were set up before the rename list the MCP server as `agent-browser-bridge`. New setups call it `anybrowser`. If a user ends up with both, both work and share one bridge.

## PostHog

Every event carries an `app` tag, because the PostHog project is shared with other products:

| Sender | `app` | `app` before the rename |
| --- | --- | --- |
| Extension | `anybrowser` | `agent-browser-bridge`, in versions up to 0.7.0 |
| Website | `anybrowser-site` | `agent-browser-bridge-site` |

The extension's `$lib` changed in the same way, from `agent-browser-bridge-extension` to `anybrowser-extension`.

Older extensions keep sending the old tags until they update, and recorded events keep the tag they were sent with. So every insight on the **anybrowser** dashboard accepts both tags, and a new insight must too, or it leaves out earlier events and older extensions.

The uninstall survey names both products, because people who remove an older extension know it by its old name.

## Messages to older extensions

The server calls the extension by both names in messages that reach people with an older extension, through `EXTENSION_LABEL` in `packages/protocol/src/constants.ts`.
