# Live view

The live view shows the Chrome tabs your agents are using as moving pictures inside the agent's own app, such as Claude Desktop. You can watch several tabs at once, open one large, and take over to click and type in it yourself. Everything stays on your computer.

It is an [MCP App](https://modelcontextprotocol.io/extensions/apps/overview): a page the MCP server gives to the app, which shows it in the conversation or in a side panel.

## Using it

Ask your agent to show you the browser. It calls `browser_watch`, and the view opens.

- **All tabs.** Each tab that an agent used recently has a small live picture, up to six. Tabs appear as agents use them, also those in the background, and disappear when they close.
- **One tab.** Click a picture to make it large.
- **Take over.** Click **Take over** and the agents are paused. You can click, drag, scroll, type and paste in the large picture.
- **Hand back.** Click **Hand back** when you are done. If the view is gone, the browser chat in Chrome's side panel has the same button.

Chrome shows its "started debugging this browser" banner while pictures are streaming. If you cancel it, the pictures stop until you click **Show it again**.

## Which apps show it

The server offers the view only to apps that say they support MCP Apps, in the `io.modelcontextprotocol/ui` client capability. Other agents do not see the tools at all, so they pay nothing for them. They can still use everything else.

In Claude Desktop, install the [extension bundle](claude-desktop-extension.md). It needs Chrome, or another Chromium browser, with the anybrowser extension.

## What agents notice

While you have control, every browser call from every agent connected to that browser, on this computer or through [anyuse](anyuse-connection.md), waits for up to 20 seconds. Then it fails with a message saying that you have control and nothing was done. A call that was waiting when you handed back fails too, and tells the agent to look at the page again, because you may have changed it. A call that was already running when you took over is cut off with a message that it may or may not have finished.

The browser chat keeps working, and so does a question the agent already asked with `browser_ask_user`. Control stays with you until you hand it back, also after the extension updates. Restarting the browser gives it back to the agents.

## Limits

- Native menus, such as the list of a `<select>`, and dialogs such as `alert()` are drawn outside the page, so the picture does not show them. Arrow keys still work in a `<select>`. A dialog has to be closed in the browser.
- Chrome's own pages, the Chrome Web Store, unloaded tabs and anybrowser's own pages have no picture.
- The view has no address bar. Ask the agent to open another page.
- A question from `browser_ask_user` opens in its own window in Chrome, so answer it there. The live view cannot show or operate that window. See [asking.md](asking.md).
- The view is in English only.
- Firefox and Safari have no live view, because it uses Chrome's `debugger` API.

## How it works

| Part | Code |
| --- | --- |
| The page | `packages/server/view/`, built into one HTML file by `npm run generate` |
| The tools and the page's resource | `packages/server/src/live.ts`, and `server/internal/session/live.go` in the Go server |
| The calls between server and extension | `proto/anybrowser/browser/v1/live.proto` and `packages/protocol/src/live.ts` |
| Streaming | `packages/extension/src/background/live.ts` and `tabStream.ts` |
| Pausing agents | `packages/extension/src/background/takeOver.ts` |
| Clicks and keys | `packages/extension/src/background/liveInput.ts` |

Besides `browser_watch` there are three tools with `visibility: ["app"]`, which the app lets only the view call: `browser_live_poll`, `browser_live_control` and `browser_live_input`. Agents never see them.

The view may not open network connections of its own, so it asks for pictures with `browser_live_poll`. The call waits in the extension until there is a new picture or something else changed. Each answer has a cursor, and the next call gets only what came after it.

Chrome sends the pictures with `Page.startScreencast`, as JPEG. Small tiles are up to 480 pixels wide with a few pictures a second, and the large picture is up to 1280 pixels wide with up to about twelve. Chrome only paints background tabs while `Emulation.setFocusEmulationEnabled` is on, so that is on while a tab is streamed. A page that does not repaint gets one screenshot instead.

Streaming stops about 12 seconds after the view last asked, so a closed app does not leave it running.

Three things are shaped by Claude Desktop:

- A tool result above about 150,000 characters may not reach the view. One answer carries at most 110,000 characters of pictures, unless a single one is larger, and a tab whose pictures are larger than that gets a lower quality.
- Some versions remove `structuredContent` from the results of local servers, so everything is JSON in a text block.
- The page asks for the `fullscreen` display mode, which opens it in the side panel.

## Testing

`e2e/live/live.test.ts` runs the view in a real MCP Apps host, built on `AppBridge` from `@modelcontextprotocol/ext-apps` in `e2e/support/appHost/`, with the default content security policy of the specification.
