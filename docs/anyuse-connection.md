# Connecting to anyuse

The extension can connect directly to [anyuse](https://anyuse.dev), a cloud service that lets agents running elsewhere use this browser. It needs no MCP server on the computer. The connection to a local server stays as it is, and both can be open at once.

This page is the contract between the extension and anyuse's server. Everything here is off until the user presses **Connect to anyuse** and approves the browser in their anyuse account.

> Release builds do not have it yet. [Turning it on](#turning-it-on) says what is left.

## Who does what

| | Extension | anyuse |
| --- | --- | --- |
| Opens the connection | Yes, to `api.anyuse.dev` | Never |
| MCP server and tools for agents | No | Yes, at `https://mcp.anyuse.dev/anybrowser` |
| Accounts, and which agent may use which browser | No | Yes |
| Which services a remote agent can reach at all | Yes | Cannot widen it |
| Turning remote access off | At once, without asking the server | Can remove the browser |

anyuse has MCP tools of its own. Both sides share only the [extension API](protocol.md) and what is on this page.

## Pairing

The extension makes an Ed25519 key pair in the browser. The private key cannot be exported, so neither the extension nor a page can read it.

Pairing is two HTTPS requests with JSON bodies.

`POST https://api.anyuse.dev/connect/pair`

```json
{
  "publicKey": "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo",
  "name": "Work",
  "platform": "darwin",
  "kind": "browser",
  "api": "anybrowser.bridge.v1"
}
```

| Field | Value |
| --- | --- |
| `publicKey` | The 32 bytes of the public key, in base64url without padding |
| `name` | The [profile's name](profiles.md), or the browser's, such as "Chrome". At most 60 characters. The user can change it when approving |
| `platform` | `darwin`, `win32`, `linux`, `cros` or `unknown` |
| `kind` | Always `browser` |
| `api` | Always `anybrowser.bridge.v1`. It says that this browser speaks the protocol on this page. Without it, the server takes the request as one from anyuse's connector |

The answer is the same as for the connector:

```json
{ "code": "ABCD-EFGH", "secret": "au_pair_...", "url": "https://app.anyuse.dev/pair?code=ABCD-EFGH", "expiresInMs": 600000, "pollEveryMs": 2000 }
```

The extension opens `url` in a new tab, and shows `code` on its setup page for the user to compare. It opens the address only if it starts with `https://`, like the server's own. Meanwhile it asks for the outcome every `pollEveryMs`:

`POST https://api.anyuse.dev/connect/pair/poll` with `{ "secret": "au_pair_..." }`

The answer has a `status` of `waiting`, `denied`, `expired` or `approved`. An approved one also has `deviceId`, `name` and `mcpUrl`, which is the address to add to an agent.

### Requests from an extension

The extension asks for no new permission, so its requests follow the rules for web pages. The server has to:

- answer the browser's `OPTIONS` request for both addresses, and send `Access-Control-Allow-Origin` with the request's `Origin`, allowing `POST` and the `Content-Type` header. It allows no credentials, and the extension sends none.
- do so only for origins that begin with `chrome-extension://`. Websites stay refused.
- accept a WebSocket from those origins too, and keep refusing one from a website.

The id in the origin proves nothing, because any program can send it. It also differs between the Chrome Web Store, other stores and development builds, so the server does not check it. The key is what proves which browser this is.

Firefox and Safari come later, with `moz-extension://` and `safari-web-extension://`.

## Opening the connection

The extension opens `wss://api.anyuse.dev/connect` and offers the WebSocket subprotocol `anybrowser.bridge.v1.proto`. The server has to choose it, or the browser drops the connection. The device's `api` from pairing says what comes after the greeting. If that and the subprotocol do not match, the server closes with 1008.

The greeting is the one the connector uses, with JSON in text frames:

1. Server: `{ "type": "challenge", "nonce": "..." }`
2. Extension: `{ "type": "auth", "deviceId": "...", "nonce": "...", "signature": "...", "release": 1 }`
3. Server: `{ "type": "welcome", "name": "Work" }`

Both nonces are 32 random bytes in base64url without padding. The signature is Ed25519, in the same encoding, over these five lines joined with `\n`, in UTF-8:

```text
anyuse/connect/v1
<host of the server, in lower case, with its port if the address has one>
<deviceId>
<nonce from the server>
<nonce from the extension>
```

The extension takes the host from the address it connected to, so a server that only looks like anyuse cannot pass the signature on to the real one.

`release` counts up when anyuse has to tell this extension from an older one. It is not the extension's version, which is in `Hello`.

[`proto/examples/anyuse-greeting.json`](../proto/examples/anyuse-greeting.json) has a worked example with a fixed key. Both sides test against it. The key in it is published in RFC 8032, so never use it for anything else.

## After the greeting

From `welcome` on, every frame is binary and holds one `ExtensionMessage` or `ServerMessage` from [`bridge.proto`](../proto/anybrowser/bridge/v1/bridge.proto), exactly as on a local connection. [protocol.md](protocol.md#connection) describes them. The server sends no request before the extension's `Hello`.

- **`Hello`** lists the services that remote agents can use. `instance_id` and `name` are left out, because the browser's identity and name in anyuse come from pairing.
- **`Request.agent`** is always set. `client.name` is the agent's name in anyuse, and `session_id` stays the same for one signed-in agent. The [activity log](activity-log.md) shows them.
- **`Agents`** is not needed. The extension ignores it on this connection.
- **`Ping`** comes from the extension every 20 seconds, which keeps its service worker awake, and the server answers `Pong`. Each side may take the connection as dead after 70 seconds without any frame.
- **`Reloading`** means that the extension is updating itself and will be back within seconds.

### What remote agents can use

| Service | For |
| --- | --- |
| `anybrowser.browser.v1.TabsService` | Listing, opening, moving and closing tabs |
| `anybrowser.browser.v1.PageService` | Reading and operating a page |

The extension answers `Unknown method` to every other service, whatever the server sends. That covers history, bookmarks, downloads, and above all `chrome.v1.DebuggerService`, whose raw commands can read the login cookies of every site. The limit is in the extension, so a mistake in the server or somebody who takes it over cannot lift it. Adding a service takes a new release of the extension.

The [extension's own pages](activity-log.md) stay closed to remote agents, as they are to local ones.

### Sizes and times

| Limit | Value | When it is reached |
| --- | --- | --- |
| Message to the server | 4 MiB | The extension answers that request with an error that says what to ask for instead, and the connection stays open. The server closes the connection if it gets more anyway |
| Message to the extension | 1 MiB | The server refuses the agent's call before sending it |
| Waiting for an answer | The server decides, but longer than a timeout inside the request | The server tells the agent, and ignores the answer if it still comes |

There is no message to cancel a request. If an agent stops waiting or is signed out, the server drops the answer.

## Closing

| Code | Closed by | Meaning | What the extension does |
| --- | --- | --- | --- |
| 4003 | Server | This browser was removed from the account, or never belonged to it | Deletes its key, and goes back to **Connect to anyuse** |
| 4009 | Server | The same key connected from somewhere else, such as a copied profile | Stays off until the user presses Connect |
| 4010 | Server | The extension is too old | Stays off until it is updated |
| 4020 | Extension | The user turned remote access off | Stays off. The server can tell agents that it was turned off, rather than offline |
| Any other | Either | Something went wrong, or the server restarts | Connects again, after 1 second at first and up to 1 minute later on |

Turning remote access off takes effect at once, also for a request that is running: its answer is not sent. Connecting again needs no new approval, because the key is still there. Pressing **Cancel** in the bar that Chrome shows while an agent controls a page turns remote access off too.

## Compatibility

anyuse is a server like any other, so the [promise](compatibility.md#what-is-promised) covers it: it works with the last three releases of the extension, and an extension works with the anyuse server that is live.

Everything the connection needs later can be added without breaking either side, because each ignores messages and fields it does not know. Two additions are expected once [guardrails](#what-comes-later) are built:

- a reason in `Error`, so that the server can tell a refusal by the user from a failure,
- a message from the extension that a request is waiting for the user, so that the server waits longer.

anyuse has to understand them before a release of the extension sends them.

## Telling the web app that the extension is there

`https://app.anyuse.dev` can ask whether this browser has the extension, so that it shows only the setup steps that are left. The page calls `chrome.runtime.sendMessage(<extension id>, { "type": "ANYBROWSER_INSTALLED" })`, and the extension answers:

```json
{ "version": "0.9.0", "canConnect": true }
```

`canConnect` says whether this build has the **Connect to anyuse** button. The answer says nothing about the user, the browser's tabs or whether an agent is connected.

`externally_connectable` in the manifest names that one origin, and the extension checks the sender again. Other websites and other extensions get no answer, so they cannot use this to find out who has the extension. The manifest key adds no install warning. Only Chromium browsers have it: Firefox lacks the key, and the web app does not ask Safari.

An extension from before this was added gives no answer either. The web app must then say that it does not know, not that the extension is missing.

## For tests of released versions

These stay the same from the first release that has them, so that a test can drive any later one. They are on the setup page, `src/welcome/index.html`.

| `data-testid` | Element |
| --- | --- |
| `anyuse-connect` | The **Connect to anyuse** button. Visible only while off |
| `anyuse-disconnect` | The button that turns remote access off, or cancels pairing. Hidden while off |
| `anyuse-code` | The code to compare. Visible while pairing, also if the tab with the approval page did not open |
| `anyuse-state` | Has `data-state`: `off`, `pairing`, `connecting` or `connected` |

There is no setting for the server's address. It is fixed when the extension is built.

## In the extension

The code is in `packages/extension/src/background/anyuse/`, and the addresses, limits and message checks are in `packages/protocol/src/anyuse.ts`.

| File | What it does |
| --- | --- |
| `remoteAccess.ts` | Pairing, connecting, turning off, and what to do after each close code. It also refuses every method outside the two services |
| `greeting.ts` | The greeting |
| `pairing.ts` | The two HTTPS requests |
| `keyStore.ts` | The key pair, in IndexedDB |
| `webApp.ts` | Who may ask whether the extension is installed |

After the greeting, `BridgeClient` runs the connection, the same class as for the local server. Calls go through the same handlers and the same activity log, where the agent is shown as "in anyuse".

- The key is an Ed25519 key that WebCrypto made without the right to export it. Chrome and Edge have this from version 137. In an older one, the page asks the user to update.
- The device's id, name and whether it is on are in `chrome.storage.local`. An open pairing is in `chrome.storage.session`, so it survives a stopped service worker but not a closed browser.
- While connected, the toolbar button's tooltip says so, and its badge is `↗` unless it shows the number of unread chat messages.
- Removing the extension deletes the key. The browser stays in the anyuse account, offline, until the user removes it there.

The unit tests and `e2e/anyuse/anyuse.test.ts` run against `packages/extension/src/test/fakeAnyuse.ts`, a stand-in for the server that checks the signature and follows this page.

## Trying it

`VITE_ANYUSE_URL` is the server's address at build time. Without it, the extension has no button for anyuse and never contacts it.

```bash
VITE_ANYUSE_URL=https://api.anyuse.dev npm run build -w anybrowser-extension
```

## Turning it on

Release builds leave `VITE_ANYUSE_URL` out, so that no release offers a service that is not there. Once anyuse's server is live and works with a build that has it:

1. Set `VITE_ANYUSE_URL` to `https://api.anyuse.dev` in `.github/workflows/publish.yml`, and where the store submissions take their package from.
2. Run [anyuse's compatibility test](npm-publishing.md#the-direct-connection-to-anyuse) against the built zip.
3. Update the store answers: the extension no longer sends browser data only to this computer. That concerns the description, the `alarms` and `debugger` permissions, and the data disclosures.

## What comes later

Checks in the extension on what a remote agent does, such as asking the user before a purchase, are planned and not part of this version. A question to the user must be in a window of the extension's own, because an agent that can click on a page can also click on a question inside it.
