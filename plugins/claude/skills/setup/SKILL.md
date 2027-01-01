---
name: setup
description: Connect Claude to the user's browser through anybrowser. Use when the user asks to set up or troubleshoot anybrowser, or when a chrome_*, safari_*, firefox_* or browser_* tool reports that no browser or extension is connected.
---

# Set up anybrowser

This plugin starts the anybrowser MCP server. The server only reaches a browser that has the anybrowser extension installed and enabled, and the plugin cannot install that extension. Walk the user through whichever step is missing.

## 1. Check what is connected

Call `browser_status`.

- If it lists a browser, setup is complete. Tell the user which browsers are connected and stop.
- If no `browser_status` tool is available, the MCP server did not start. Go to step 3.
- If it lists no browser, go to step 2.

## 2. Install the browser extension

Ask the user which browser they want to connect.

### Chrome and other Chromium browsers

Send the user to the Chrome Web Store listing, https://chromewebstore.google.com/detail/anybrowser/kmhcfgambmbglmgdjmdlkhcfkfpkddgb, and ask them to click **Add to Chrome**. The same listing works in Edge, Brave and other Chromium browsers; Edge first asks the user to allow extensions from other stores.

The extension's setup page opens and turns green once it reaches the server. This takes up to 30 seconds. Call `browser_status` again to confirm.

### Safari

Safari needs a macOS app built from source with Xcode. Point the user to the Safari section of https://github.com/anyusedev/anybrowser#safari and offer to run the build commands for them.

### Firefox

Firefox 140 or later loads the extension as a temporary add-on built from source. Point the user to the Firefox section of https://github.com/anyusedev/anybrowser#firefox and offer to run the build commands for them. Firefox has no page control tools, so use `firefox_*` tools for tabs, tab groups, history, bookmarks and downloads only.

## 3. Check the server

The server is the `agent-browser-bridge-mcp` npm package, started with `npx`. It needs Node.js 20 or later.

1. Run `node --version`. If Node.js is missing or older than 20, help the user install the current LTS release and check that `npx` works.
2. Ask the user to run `/mcp` and check the state of the `anybrowser` server, then reconnect it or run `/reload-plugins`.

## 4. Extension installed but still not connected

- The browser must be open with the extension enabled. It reconnects on its own within about 30 seconds.
- Each browser profile needs its own copy of the extension.
- The extension was called Agent Browser Bridge before version 0.8.0, so the browser may still list it under that name. It is the same extension.
- If the user also added the server by hand with `claude mcp add`, both copies work and share one bridge. The manual one is called `anybrowser`, or `agent-browser-bridge` if they added it before the rename. They can remove it with `claude mcp remove <name>`.

## After setup

Suggest a first request, such as listing the open tabs. These are the user's own signed-in browsers, so confirm before submitting forms, sending messages, purchasing or deleting anything.
