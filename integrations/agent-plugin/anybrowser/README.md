# anybrowser

Let your agent organise your browser tabs and operate web pages in the browser you already use, with your existing tabs and signed-in sessions.

The agent can find, group, pin and close tabs across windows, search your history, bookmarks and Reading List, reopen recently closed tabs, and inspect, click and type in pages. Chrome supports all of this. Firefox supports everything except the Reading List, tabs on other devices and acting in pages. Safari supports tabs and windows.

## Requirements

- The anybrowser extension in Chrome, Safari or Firefox. The plugin cannot install it for you. Add it to Chrome from the [Chrome Web Store](https://chromewebstore.google.com/detail/anybrowser/kmhcfgambmbglmgdjmdlkhcfkfpkddgb), or follow the [install steps](https://github.com/anyusedev/anybrowser#install) for Safari or Firefox.
- Node.js 20 or later.

After installing the plugin, ask your agent to set up anybrowser. It checks whether a browser is connected and helps with the missing step.

## What the plugin contains

- An MCP server, `anybrowser`, that gives the agent the browser tools.
- A skill, `setup`, that connects a browser and helps when something does not work.

## What it runs, sends and fetches

- It starts the MCP server with `npx`, which downloads the open-source [`@anyusedev/anybrowser`](https://www.npmjs.com/package/@anyusedev/anybrowser) package and its dependencies from the npm registry (`registry.npmjs.org`). It always runs the version named in `mcp.json`. `--no-update` turns off the server's own updates, so a newer server only comes with a newer version of this plugin.
- The server makes no outbound requests. It listens on `127.0.0.1` only. The browser extension connects to it there, and browser data travels over that local connection to your agent.
- Several agents on one computer can share the browser. They reach each other over the same local connection.
- The server sends no analytics. The browser extension has optional usage analytics that you can turn off in its settings; see the [privacy policy](https://github.com/anyusedev/anybrowser/blob/main/PRIVACY.md).

Your agent receives tab titles, URLs and page contents, passes them to the model you use, and can act in pages where you are signed in. It is instructed to confirm with you before submitting forms, sending messages, purchasing or deleting anything.

## Source and licence

Source code, issues and documentation are at https://github.com/anyusedev/anybrowser. Licensed under AGPL-3.0-only.
