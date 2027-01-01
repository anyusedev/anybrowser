# Go server

The MCP server is being rewritten in Go, in `server/`, as one shared background server with a small connector for each agent. Until it can replace the Node.js server in `packages/server`, it is not published and no agent uses it.

## What is there

| Package | Holds |
| --- | --- |
| `internal/schema` | The generated descriptors of the extension API, and the manifest with the browser tools and conversion rules |
| `internal/wire` | The messages between the server and the extension, in Protocol Buffers and in the JSON form that older extensions speak, and the messages between agent sessions that share a browser |
| `internal/bridge` | The browser connection: port 17373, the connected browsers and profiles, and sharing them with other sessions |
| `internal/instances` | How messages to the agent describe a browser instance |
| `internal/version` | Comparing versions |

`internal/wire` does the same as `api.ts`, `mapping.ts` and the server half of `codec.ts` in `packages/protocol/src`. Results stay raw JSON with their fields in schema order, as agents get them from the Node.js server. The one difference is that objects whose shape the page decides, such as a value from `page.evaluate`, come back with their keys sorted.

## Browser connection

`internal/bridge` does the same as `bridge.ts` in `packages/server/src`, and sends the same messages. Released Node.js servers can therefore join a Go server, a Go server can join them, and whichever is newer takes the port over. [sessions.md](sessions.md) describes this from the outside.

It differs in these ways, because one Go server will serve many agent sessions:

- `SetAgents` takes all of its sessions. While another server holds the port, the Go server opens one connection for its requests and one more for every further session, so that the extension still lists each of them. Node.js servers know only one session per connection.
- After taking the port over from an older server, calls wait for the browsers that were connected to it instead of failing until they are back.
- Connecting to the server that holds the port gives up after 5 seconds.

One lock guards all state of the bridge. Each connection has its own goroutine for reading and one for writing, and messages are queued under that lock, so they leave in the order the state changed.

## Generated schema

Nothing about a tool or a message is written twice. `npm run generate`, which `npm ci` also runs, writes three files to `server/internal/schema/gen/`:

| File | Holds |
| --- | --- |
| `api.binpb` | The descriptors of every `.proto` file |
| `manifest.json` | Each browser tool with its name, title, description, input schema and annotations, plus the conversion rules from `api.ts` and `mapping.ts`. Built by `packages/protocol/src/manifest.ts` |
| `fixtures.json` | The samples from `packages/protocol/src/samples.ts` with their encoded bytes, used only by tests. Built by `packages/protocol/src/fixtures.ts` |

The files are not committed, so run `npm ci` before building the Go server. The server reads the descriptors when it starts instead of using generated Go types, so generating needs no Go tools and a new tool needs no Go code.

The first two files are embedded in the binary with `go:embed`. Go writes that directive as a comment, which makes it the one exception to this repository's rule against comments.

## Commands

Go 1.27 or later is required. Some tests share a browser with the Node.js server, so run `npm run build -w packages/server` first. Then run these in `server/`:

```bash
go test ./...
go vet ./...
gofmt -l .
```
