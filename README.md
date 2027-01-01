# anybrowser

**Control your own browser with any AI agent you like.**

## Why use it

Connect your MCP-compatible agent to the browser you already use, with your existing tabs and signed-in sessions.

- **Organise your real browser.** Find tabs across windows, group, pin, mute, duplicate or unload them, open, focus and close windows, preview an organisation plan and undo the last applied plan.
- **Pick up earlier work in Chrome and Firefox.** Search browsing history, list recently closed tabs and reopen them with their back and forward history. Chrome also lists the tabs open on your other signed-in devices.
- **Use what your browser keeps for you.** In Chrome and Firefox, search, create and organise bookmarks, find, start and show downloads, see your most visited sites, search with your default search engine, and get a desktop notification when an agent finishes. Chrome adds the Reading List.
- **Act on Chrome pages.** Inspect page structure, take screenshots, click, type, scroll, navigate and call page-provided WebMCP tools.
- **Chat with your agent from Chrome's side panel.** Ask your agent to continue in the browser and keep talking to it there, instead of switching back to its window between steps. See [docs/chat.md](docs/chat.md).
- **Watch and take over without leaving your agent's app.** In Claude Desktop and other apps that support MCP Apps, a live view shows the Chrome tabs your agents use, several at once. Take over to click and type yourself, then hand back. See [docs/live-view.md](docs/live-view.md).
- **Confirm in the page you're looking at.** Before the agent submits, sends, buys or deletes something, it can ask you in a small popover in the tab, and your click goes straight back to it. Works in Chrome, Safari and Firefox; see [docs/asking.md](docs/asking.md).
- **Share one browser across agents.** Multiple agent processes connect through a shared local bridge, with automatic host failover. The extension lists each agent session with its project, last activity and the browser profiles it used; see [docs/sessions.md](docs/sessions.md).
- **See what agents did.** An activity log on your device records every call agents make to the browser: which agent, which page, with which parameters and whether it worked. Search or export it if something looks wrong. See [docs/activity-log.md](docs/activity-log.md).
- **Connect multiple browsers and profiles.** Chrome, Safari and Firefox can connect together; Chromium profiles and instances are addressed separately. Ask your agent to tell your profiles apart and it shows you a few tabs from each, then names them, so "my Work Chrome" just works. Safari supports tabs and windows. Firefox adds tab groups, tab plans, history, sessions, bookmarks, downloads, search and notifications; see [docs/firefox.md](docs/firefox.md). Chrome also supports the Reading List, page control, the chat panel and the live view. See [docs/profiles.md](docs/profiles.md).
- **In your language.** The extension's pages follow your browser's language, in every language the Chrome Web Store supports. See [docs/localisation.md](docs/localisation.md).
- **Choose your agent.** Use Cursor, VS Code, Claude Code or another MCP client. The bridge runs locally. Your chosen agent can receive browser data and act in signed-in pages, so connect only agents you trust. Optional usage analytics can be disabled in extension settings; see the [privacy policy](PRIVACY.md).

## Install

Node.js 20 or later is required for the MCP server.

anybrowser was called Agent Browser Bridge before version 0.8.0, so your browser may show that name until the extension updates. An agent you set up under the old name keeps working and keeps getting updates. See [docs/naming.md](docs/naming.md).

### 1. Install the Chrome extension

Add [anybrowser from the Chrome Web Store](https://chromewebstore.google.com/detail/anybrowser/kmhcfgambmbglmgdjmdlkhcfkfpkddgb). Edge, Brave and other Chromium browsers install it from the same listing; Edge first asks you to allow extensions from other stores.

The setup page opens automatically. To reopen it, click the toolbar icon to open the side panel, then click the gear button.

To try a release before it reaches the store, download the extension ZIP from [GitHub Releases](https://github.com/anyusedev/anybrowser/releases) and unzip it, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and select the unzipped folder. An unpacked copy does not update itself, so remove it when you switch to the store version.

### 2. Connect your agent

Use the setup page's install buttons for **Cursor** or **VS Code**.

Or copy the setup page's **agent setup prompt** and paste it into your agent. It checks for Node.js and then adds the MCP server to the agent's own configuration. An agent can also set itself up from <https://anyuse.dev/anybrowser/llms.txt>.

For **Claude Code**, run:

```bash
claude mcp add anybrowser -- npx -y @anyusedev/anybrowser@latest
```

For **Claude Desktop**, download [`agent-browser-bridge.mcpb`](https://github.com/anyusedev/anybrowser/releases/latest/download/agent-browser-bridge.mcpb) from the latest release and open it. Claude Desktop installs it as an extension and runs it with its built-in Node.js, so you do not need Node.js installed.

For **another MCP client**, add this to its MCP configuration and restart the client:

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

The setup page and toolbar indicator turn green when an agent connects. Try asking it to list your Chrome tabs.

The extension and the server update themselves while running, so you don't need to restart your browser or agent after a release. See [docs/updates.md](docs/updates.md).

### Safari

The Safari extension is being prepared for the Mac App Store; see [docs/safari-app-store.md](docs/safari-app-store.md). Until it is published, build the macOS app from source with Xcode installed:

```bash
git clone https://github.com/anyusedev/anybrowser.git
cd anybrowser
npm ci
npm run build:safari -w anybrowser-extension
```

Open the generated project in `packages/extension/safari/` with Xcode, select the macOS scheme and run it. In Safari, enable **Settings > Advanced > Show features for web developers**, choose **Develop > Allow Unsigned Extensions**, and enable anybrowser under **Settings > Extensions**. Allow website access so Safari can read tab titles and URLs, then connect your agent as above.

### Firefox

The Firefox extension is not on addons.mozilla.org yet. Until it is, build it from source. It needs Firefox 140 or later:

```bash
git clone https://github.com/anyusedev/anybrowser.git
cd anybrowser
npm ci
npm run build:firefox -w anybrowser-extension
```

In Firefox, open `about:debugging#/runtime/this-firefox`, click **Load Temporary Add-on** and choose `packages/extension/dist-firefox/manifest.json`. Firefox removes a temporary add-on when it quits. Then connect your agent as above. [docs/firefox.md](docs/firefox.md) lists what works in Firefox and what does not.

## Supported extension APIs

Agents reach these browser extension APIs through MCP tools named after the browser, the API and the method, such as `chrome_tabs_list` or `firefox_bookmarks_search`.

| API | Methods | Chrome | Firefox | Safari |
| --- | --- | --- | --- | --- |
| `windows` | `list`, `create`, `update`, `remove` | Yes | Yes | Yes |
| `tabs` | `list`, `create`, `navigate`, `waitFor`, `update`, `move`, `duplicate`, `close` | Yes | Yes | Yes |
| `tabs` | `group`, `ungroup`, `discard` | Yes | Yes | No |
| `tabGroups` | `list`, `update`, `move` | Yes | Yes | No |
| `history` | `search`, `getVisits` | Yes | Yes | No |
| `sessions` | `getRecentlyClosed`, `restore` | Yes | Yes | No |
| `sessions` | `getDevices` | Yes | No | No |
| `bookmarks` | `search`, `getRecent`, `getChildren`, `getSubTree`, `create`, `update`, `move`, `remove`, `removeTree` | Yes | Yes | No |
| `downloads` | `search`, `download`, `show`, `erase` | Yes | Yes | No |
| `topSites` | `get` | Yes | Yes | No |
| `search` | `query` | Yes | Yes | No |
| `notifications` | `create`, `clear` | Yes | Yes | No |
| `readingList` | `query`, `addEntry`, `updateEntry`, `removeEntry` | Yes | No | No |
| `debugger`, as `page` | `snapshot`, `click`, `hover`, `type`, `pressKey`, `scroll`, `screenshot`, `waitFor`, `evaluate`, `listTools`, `callTool` | Yes | No | No |
| `debugger`, as `cdp` | `send`, `detach` | Yes | No | No |

Some features combine several APIs:

| Feature | Tools | Chrome | Firefox | Safari |
| --- | --- | --- | --- | --- |
| Tab plans with undo | `plan_apply`, `plan_undo` | Yes | Yes | No |
| [Asking you in the page](docs/asking.md) | `browser_ask_user` | Yes | Yes | Yes |
| [Chat panel](docs/chat.md) | `browser_chat_send`, `browser_chat_receive` | Yes | No | No |
| [Live view](docs/live-view.md), in apps that support MCP Apps | `browser_watch` | Yes | No | No |

[docs/firefox.md](docs/firefox.md) lists where Firefox behaves differently from Chrome.
