# Go server

The MCP server is being rewritten in Go, in `server/`, as one shared background server with a small connector for each agent. Until it can replace the Node.js server in `packages/server`, it is not published and no agent uses it.

## What is there

| Package | Holds |
| --- | --- |
| `internal/schema` | The generated descriptors of the extension API, and the manifest with the browser tools and conversion rules |
| `internal/wire` | The messages between the server and the extension, in Protocol Buffers and in the JSON form that older extensions speak |

`internal/wire` does the same as `api.ts`, `mapping.ts` and the server half of `codec.ts` in `packages/protocol/src`. Results stay raw JSON with their fields in schema order, as agents get them from the Node.js server. The one difference is that objects whose shape the page decides, such as a value from `page.evaluate`, come back with their keys sorted.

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

Go 1.27 or later is required. Run these in `server/`:

```bash
go test ./...
go vet ./...
gofmt -l .
```
