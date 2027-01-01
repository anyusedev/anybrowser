# Extension API and bridge protocol

There are two layers, and each has its own definition:

- **The extension API** is what the browser extension offers to a server: typed methods, modelled on the browsers' own extension APIs. It is defined with Protocol Buffers in [`proto/`](../proto/anybrowser), at the top of the repository and outside any TypeScript package, so servers in other languages can be generated from the same files.
- **The MCP tools** are what the server offers to agents. Their names, descriptions, parameters and defaults are the zod schemas in `packages/protocol/src/tools.ts`, `chat.ts` and `ask.ts`.

The server turns tool calls into extension API calls. An agent sees the same tools and the same JSON whichever protocol the extension speaks.

## Packages

| Package | Holds |
| --- | --- |
| `anybrowser.bridge.v1` | The connection itself: `Hello`, `Request`, `Response`, `Ping`, `Agents` |
| `anybrowser.browser.v1` | Services that mean the same in every browser that has them: windows, tabs, tab groups, plans, search, page control, chat, questions and the instance name |
| `anybrowser.chrome.v1` | Chrome's own APIs: history, sessions, bookmarks, downloads, top sites, notifications, the Reading List and the debugger |
| `anybrowser.firefox.v1` | Firefox's own APIs: history, sessions, bookmarks, downloads, top sites and notifications |
| `anybrowser.lifecycle.v1` | The options that record when something was added, deprecated and removed |

A service belongs in `browser.v1` only when its fields mean the same in every browser that has it. Otherwise each browser gets its own service, modelled on that browser's extension API, even when the two look alike. A closed tab's `last_modified`, for example, is in seconds in `chrome.v1.Session` and in milliseconds in `firefox.v1.Session`.

Sharing a service does not mean every browser has it. Each extension lists the services that hold at least one of its browser's methods in `browserApis`, from `browser.v1` and from its own package. When a browser only lacks one field of a shared message, the field is `optional` and the browser leaves it empty: Safari sends no `Tab.group_id`.

Each browser API namespace is a service, and each method has its own request and response message. Values whose shape the page or browser decides stay open: the result of `PageService.Evaluate`, page tool input and output, and debugger command parameters and results.

## Connection

The extension connects to the server's local WebSocket (port 17373 by default), because an extension cannot listen for connections. The server then calls the extension over it.

Both sides agree on a WebSocket subprotocol when the connection opens:

| Subprotocol | Frames |
| --- | --- |
| `anybrowser.bridge.v1.proto` | Binary, one `ExtensionMessage` or `ServerMessage` each |
| `anybrowser.json`, or none | JSON text, as in 0.7.0 and earlier |

The extension offers both, JSON first. A current server picks protobuf. A server from before the typed API picks the first one offered, so it gets JSON. An older extension offers none and also gets JSON.

With protobuf, the extension's `Hello` lists the services it implements. A `Request` names its method in full, such as `anybrowser.browser.v1.TabsService/List`, and carries the encoded request message; the `Response` carries the encoded response message or an error. The server does not call a service the extension did not list. An extension that is asked for a method it does not have answers `Unknown method`, and one that gets an argument or a value it does not know answers with an error instead of ignoring it. [compatibility.md](compatibility.md#what-agents-are-told) lists what the agent is told.

The same messages also go over the direct connection to anyuse, which is being built. [anyuse-connection.md](anyuse-connection.md) describes how it opens and what it leaves out.

The connection between agent sessions that share one bridge (see [updates.md](updates.md)) is a different link. It stays JSON, so a newer server can still join an older host and take hosting over from it.

## Compatibility

Extensions and servers update at different times, so each side works with the last three releases of the other. Presubmit compares the `.proto` files with the released ones and fails on a change that breaks them; see [compatibility.md](compatibility.md#api-definitions).

- **Compatible changes** stay in the same package version: a new service, a new method, or a new field with a new number. Older code ignores result fields it does not know. The server does not send an argument to an extension that is too old for it, so a new argument must be optional and must not have a default, which would be sent on every call.
- **Breaking changes** get a new package version, such as `browser.v2`. The extension implements the old and new services side by side and lists both. The server uses the newest one it shares with the extension; `apiServicesNewestFirst` in `packages/protocol/src/api.ts` sets that order.

The JSON protocol counts as the version before `v1`. It can go once no supported release needs it.

### Renaming

Encoded messages hold field numbers, not names, so renaming a message, a field or an enum value, or moving a message to another package, does not affect older extensions or servers. Never change or reuse a number. The TypeScript mapping matches fields and enum values to the tools' JSON by name, so rename them there too.

Package, service and method names are different: `Hello.services` and `Request.method` send them as text. After a release, renaming one means supporting the old name next to the new one until no supported release uses it.

### Marking when something changed

Services, methods, fields and enum values say in which release they changed, using the options in `lifecycle.proto`:

```proto
service TabsService {
  option (lifecycle.v1.service).since = "0.8.0";

  rpc Fold(TabsServiceFoldRequest) returns (TabsServiceFoldResponse) {
    option (lifecycle.v1.method).since = "0.9.0";
  }
}

message Tab {
  optional int32 old_id = 20 [
    deprecated = true,
    (lifecycle.v1.field) = {
      deprecated_since: "0.9.0"
      removed_in: "0.12.0"
    }
  ];
}
```

- For `since` and `deprecated_since`, use the version in `packages/extension/package.json`, which is always the [next release](npm-publishing.md#version-numbers).
- Every service has a `since`. Anything inside it that has none was there from the start. `0.8.0` is the first release with the typed API, although most methods existed in the JSON protocol before.
- `deprecated_since` goes together with protobuf's own `deprecated = true`, which makes the generated code warn.
- The server reads these marks to tell which tools, arguments and values a connected extension has. A missing mark means the agent is not warned, so presubmit [requires them](compatibility.md#api-definitions).
- `removed_in` is the release that will no longer have it, at least three minor releases after `deprecated_since`, because each side works with the [last three releases](compatibility.md) of the other. In that release, delete the element and list its number and name as `reserved`.

`npm test` checks these rules. It fails when a `since` or `deprecated_since` is later than the next release, and when something is still there although its `removed_in` is the next release or earlier. If you change the number of the next release, change the marks that use it too. The options are part of the generated descriptors, so other languages can read them too.

## TypeScript

- `packages/protocol/src/api.ts` lists the services, matches each method to its bridge method name (`tabs.list`), and encodes and decodes parameters and results.
- `packages/protocol/src/mapping.ts` converts between typed messages and the JSON objects that the tools and the extension's handlers use.
- `packages/protocol/src/codec.ts` holds the two protocols. `BridgeClient` in the extension and `ExtensionBridge` in the server pick a codec for each connection and otherwise do not know which protocol is in use.

Every parameter is `optional` or required as in the tool's zod schema. The extension checks parameters against that schema, which also has the ranges and defaults.

Tab group ids are `int64`, because Firefox's have 16 digits. They still fit a JavaScript number exactly.

Times are `double`, because browsers report fractions of a millisecond.

A tab outside any group has `group_id` -1, as in Chrome's own API. Agents see it as `null`.

### Adding a method

1. Add the tool to `tools.ts`, and its handler to the extension.
2. Add the method and its messages to the service's `.proto` file, with a `since`. If browsers have their own version of the service, add it to each one that offers the tool. Then run `npm run generate`.
3. If the tool's result is a bare list or object rather than a message with named fields, add it to `bareResults` in `api.ts`.
4. Add a sample to `samples` in `packages/protocol/src/samples.ts`, and one to `firefoxSamples` if the method is in `firefox.v1`. The tests fail when a tool has no method, when their parameters differ, or when a sample does not survive the round trip.
5. In `packages/server/src/toolReference.ts`, add the browser APIs that the handler calls to `apiCalls`, and the method to what it lets an agent do in `capabilities`. Then run `npm run docs:tools`, which rewrites the lists of what each browser can do, the tool definitions and the API tables in the [README](../README.md#mcp-tools). Run it after any change to a tool's description or parameters too.

## Generating code

The TypeScript code is generated with [buf](https://buf.build) and [protoc-gen-es](https://github.com/bufbuild/protobuf-es), both installed from npm. `npm ci` and `npm install` run it through the root `postinstall` script. After changing a `.proto` file, run:

```bash
npm run generate
```

`packages/protocol/scripts/generate.ts` runs `buf generate` with the plugin settings written in the script, so there are no buf YAML files. The output goes to `packages/protocol/src/gen/`. It is TypeScript with enums, which Node cannot load directly, so scripts that run in plain Node (`store:assets`, `e2e:manual:chrome` and `build:site`) import what they need from `constants.ts` or `tools.ts` rather than from the package's index. It is not committed, because generated code is full of comments, which this repository's code does not use.

The same command writes the schema the Go server uses to `server/internal/schema/gen/`; see [go-server.md](go-server.md#generated-schema).

To generate another language, add its plugin to the `plugins` list in the script. Keep options such as `go_package` out of the `.proto` files, so the schema names no language.

`npx buf lint proto` checks the schema against buf's standard rules, and `npx buf format -w proto` formats it.
