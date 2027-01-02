# Go server

The MCP server is being rewritten in Go, in `server/`, as one shared background server with a small connector for each agent. Agents still get the Node.js server in `packages/server`, unless they [ask for this one](#starting-from-npm).

## What is there

| Package | Holds |
| --- | --- |
| `cmd/anybrowser` | The program: the connector without arguments, the shared server with `serve`. The server runs `update` and `version` itself |
| `internal/connector` | The connector that each agent runs |
| `internal/shared` | The shared server: its sessions, when it stops, and how a newer one replaces it |
| `internal/link` | The private socket between the two, the lock and the greeting |
| `internal/background` | Starting a process that outlives the agent |
| `internal/schema` | The generated descriptors of the extension API, the manifest with the browser tools and conversion rules, and the instructions, prompts and tools that no single browser owns |
| `internal/wire` | The messages between the server and the extension, in Protocol Buffers and in the JSON form that older extensions speak, and the messages between agent sessions that share a browser |
| `internal/availability` | Which tools, arguments and values a connected extension lacks, from its version |
| `internal/bridge` | The browser connection: port 17373, the connected browsers and profiles, and sharing them with other sessions |
| `internal/session` | The MCP sessions: every tool and prompt, and what each session keeps for itself |
| `internal/instances` | Which browser instance a session uses, and how messages to the agent describe it |
| `internal/version` | Comparing versions |
| `internal/versions` | The downloaded versions: getting a newer one from npm, and which one to start |

`internal/wire` does the same as `api.ts`, `mapping.ts` and the server half of `codec.ts` in `packages/protocol/src`. Results stay raw JSON with their fields in schema order, as agents get them from the Node.js server. The one difference is that objects whose shape the page decides, such as a value from `page.evaluate`, come back with their keys sorted.

## Connector and shared server

An agent runs `anybrowser`, the connector, and talks MCP to it over standard input and output. The connector passes those messages on to one shared server in the background, and starts it if none is running. Each `AGENT_BROWSER_BRIDGE_PORT` has its own shared server.

The two meet in `~/.anybrowser`, which only the user can open:

| File | Holds |
| --- | --- |
| `server-17373.sock` | The Unix socket that connectors join. Windows 10 and later have these too, so there is no separate code for named pipes |
| `server-17373.lock` | Locked by the running server, so that there is only one. The system frees the lock if the server crashes |
| `server-17373.log` | What the server reports, emptied at the next start once it is over 1 MB |
| `secret` | What servers use to [prove that they run as this user](sessions.md#who-may-join). Node.js servers use it too |
| `versions/0.9.0/` | The program of one version, and in `stops` how often it just crashed |

A connector can stay old for days, so it knows little. It sends one line with its version, session id, start time and project folder. The server answers with one line that has its own version and whether it accepts the session. After that, the agent's MCP messages pass through unchanged, except for the cases below.

**Starting.** A connector that finds no server starts one and keeps trying to join. If several start at once, the servers that do not get the lock stop again. If no server answers within 15 seconds, or it cannot start at all, the connector runs a full server itself and joins port 17373 as Node.js sessions do.

**Outliving the agent.** The server runs in its own session on macOS and Linux, and outside the agent's process group and job on Windows where the agent allows that. On Linux with systemd it also gets its own scope. It receives only the environment variables it needs, such as `PATH`, proxy and npm settings, so it does not hold on to an agent's API keys.

**Stopping.** The server stops 10 minutes after its last session ends.

**Crashes.** When the connection breaks, the connector joins or starts a server again and repeats the agent's `initialize` message. Requests that were running are sent again, except tool calls: for those the agent gets an error saying that the tool may or may not have taken effect. Repeated crashes make the connector wait longer, up to 30 seconds.

**Different versions.** The newest version serves everyone. An older connector joins a newer server. A newer connector starts its own server, which asks the older one to make way. The older one frees the lock, waits until the newer one answers, and then sends its connectors `anybrowser/move`. They join the newer server for new requests, and keep the old connection until what is running there has finished or a minute has passed. If the newer server does not appear within 15 seconds, the older one carries on.

**Updates.** A minute after it starts and then every hour, the shared server asks npm for the latest version of `@anyusedev/anybrowser`. It uses the registry npm is configured with. If there is a newer one, it:

1. downloads the package with the program for this system, such as `@anyusedev/anybrowser-darwin-arm64`, and compares it with the SHA-512 checksum in the registry;
2. runs the new program once to see that it works on this computer;
3. starts it as the next server, which replaces the running one as described above.

The check and the download run in a process of their own, so their memory is free again afterwards.

Connectors start servers from the `versions` folder and not from the npm cache, because `npx` can delete a version there while it is running. A connector copies its own version there first. It starts the newest version in the folder that works, or its own if that is newer.

**Bad updates.** A version that crashes within a minute of starting, twice in a row, is not used for a day. The same goes for one that does not run at all. Until then connectors start the version before it. Once a version has run for a minute, all older ones but one are deleted.

| Variable | Changes |
| --- | --- |
| `AGENT_BROWSER_BRIDGE_PORT` | The port for the browser extension |
| `AGENT_BROWSER_BRIDGE_EXTENSION_ID` | The only Chrome extension that may connect |
| `AGENT_BROWSER_BRIDGE_DIR` | The folder used instead of `~/.anybrowser`. Node.js servers use it for the secret |
| `AGENT_BROWSER_BRIDGE_IDLE_SECONDS` | How long the server waits without sessions before it stops |

The server uses the variables of the connector that started it.

On Linux with no browser connected, one session uses 19 MB, three use 25 MB and five use 31 MB, server included. Each connector adds 4 to 7 MB. Three sessions of the Node.js server use 287 MB. These figures count shared memory once and leave out `npx`.

## Starting from npm

Agents keep running `npx -y @anyusedev/anybrowser@latest`. The package has a small Node.js entry point, `packages/server/src/index.ts`. With `AGENT_BROWSER_BRIDGE_SHARED=1` in the agent's MCP configuration, it starts the Go program. Without it, or with [`--no-update`](updates.md#turning-updates-off), it starts the Node.js server as before.

```json
{
  "mcpServers": {
    "anybrowser": {
      "command": "npx",
      "args": ["-y", "@anyusedev/anybrowser@latest"],
      "env": { "AGENT_BROWSER_BRIDGE_SHARED": "1" }
    }
  }
}
```

The program comes in one package for each system, such as `@anyusedev/anybrowser-darwin-arm64`. The main package lists all six as optional dependencies, and npm installs only the one that fits. If the program is missing or cannot start, for example because npm was told to leave out optional dependencies, the entry point says so on standard error and starts the Node.js server.

- **macOS and Linux:** the program replaces the Node.js process, so that process needs no memory afterwards. Node.js can do this since 22.15. On older versions, and on Windows, the entry point stays and waits for the program to end. `npx` itself stays on every system.
- **Time:** on Linux, the first answer to an agent takes about 40 ms from the entry point, compared with 350 to 450 ms for the Node.js server. `npx` adds about 600 ms to both, because it asks the registry for the latest version.
- **Updates from a Node.js session:** a launcher with `AGENT_BROWSER_BRIDGE_SHARED=1` that [updates](updates.md#launcher-and-worker) to a version with the Go program runs it as its worker. The session keeps its id and start time.

`packages/server/npm/` builds the packages and publishes them; see [npm-publishing.md](npm-publishing.md#packages). `e2e/package/` installs them with npm and starts them.

## Browser connection

`internal/bridge` does the same as `bridge.ts` in `packages/server/src`, and sends the same messages. Released Node.js servers can therefore join a Go server, a Go server can join them, and whichever is newer takes the port over. [sessions.md](sessions.md) describes this from the outside.

It differs in these ways, because one Go server will serve many agent sessions:

- `SetAgents` takes all of its sessions. While another server holds the port, the Go server opens one connection for its requests and one more for every further session, so that the extension still lists each of them. Node.js servers know only one session per connection.
- After taking the port over from an older server, calls wait for the browsers that were connected to it instead of failing until they are back.
- Connecting to the server that holds the port gives up after 5 seconds.

One lock guards all state of the bridge. Each connection has its own goroutine for reading and one for writing, and messages are queued under that lock, so they leave in the order the state changed.

## Extensions of another release

The Go server tells agents [the same](compatibility.md#what-agents-are-told) as the Node.js server about an extension that lacks something. `internal/availability` does the same as `availability.ts`, and `internal/instances/outdated.go` words the messages like `outdated.ts`. Both servers read the same lifecycle marks: Go finds them in `api.binpb`. Go tests put their own marks on the API with `schematest.Mark`.

## MCP sessions

`internal/session` does the same as `mcp.ts`, `chat.ts`, `ask.ts`, `live.ts`, `naming.ts` and `session.ts` in `packages/server/src`. `Server.Serve` runs one session over any MCP transport and returns when the agent leaves. All sessions share one list of tools, so a further session costs little memory. The tools and the page of the [live view](live-view.md) are left out of the lists for agents that cannot show it.

Each session keeps its own browser instance, its own browser chats and its own project folder. A session that switches to the "Work" profile does not move the others there. The project is the one the connector reports, until the agent lists its own workspace folders.

An agent can send several tool calls at once. They run side by side, but each one starts only after the one before it has been sent to the browser, has to wait for the browser, or has ended. So the browser gets them in the agent's order, as from the Node.js server. `internal/session/turns.go` does this by not reading the next message until then. The server that holds port 17373 does the same for sessions that join it.

It differs from the Node.js server in these ways:

- Invalid arguments get the same kind of error result, but the details are worded by the JSON Schema library instead of Zod. The message about an argument the tool does not take is the same.
- It speaks the MCP versions from 2024-11-05 to 2025-11-25. Its SDK already knows a newer one, which stays off while the Node.js server does not have it. The Node.js server also accepts the draft version 2024-10-07.

## Generated schema

Nothing about a tool or a message is written twice. `npm run generate`, which `npm ci` also runs, writes five files to `server/internal/schema/gen/`:

| File | Holds |
| --- | --- |
| `api.binpb` | The descriptors of every `.proto` file |
| `manifest.json` | Each browser tool with its name, title, description, input schema and annotations, plus the conversion rules from `api.ts` and `mapping.ts`. Built by `packages/protocol/src/manifest.ts` |
| `surface.json` | The version of the npm package, the server's instructions, its two prompts, the `browser_*` tools, and the tools and resource of the live view. `packages/server/src/surface.ts` reads them from the Node.js server through an MCP client |
| `live.html` | The page of the live view. Built by `packages/server/view/build.ts` |
| `fixtures.json` | The samples from `packages/protocol/src/samples.ts` with their encoded bytes, used only by tests. Built by `packages/protocol/src/fixtures.ts` |

The files are not committed, so run `npm ci` before building the Go server. The server reads the descriptors when it starts instead of using generated Go types, so generating needs no Go tools and a new browser tool needs no Go code. A new `browser_*` tool does.

All of them except `fixtures.json` are embedded in the binary with `go:embed`. Files for macOS and Linux only start with `go:build unix`. Go writes these directives as comments, which makes them the one exception to this repository's rule against comments.

## Commands

Go 1.27 or later is required. Some tests share a browser with the Node.js server, so run `npm run build -w packages/server` first. Then run these in `server/`:

```bash
go test ./...
go vet ./...
gofmt -l .
```

`npm run build:go` in the repository's root builds `server/dist/anybrowser`, and `npm run test:e2e:go` runs the [end-to-end tests](testing.md) against it.
