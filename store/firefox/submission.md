# Firefox Add-ons Submission

Copy for [addons.mozilla.org](https://addons.mozilla.org/developers/). Review it against the package and the [privacy policy](../../PRIVACY.md) before each submission. What to settle before the first one: [Before publishing](../../docs/firefox.md#before-publishing).

## Listing

| Field | Value |
| --- | --- |
| Distribution | On this site |
| Package | `anybrowser-firefox-<version>.zip` from the GitHub release |
| Platforms | Firefox for desktop only, not Android |
| Name | anybrowser |
| Add-on URL | anybrowser |
| Categories | Tabs; Other |
| Licence | GNU Affero General Public License v3.0 |
| Support website | https://github.com/anyusedev/anybrowser/issues |
| Homepage | https://anyuse.dev/anybrowser/ |
| Experimental | No |
| Requires payment | No |
| Privacy policy | Yes. Paste the text of [PRIVACY.md](../../PRIVACY.md) |

## Summary (250 characters)

Control your own browser with any AI agent you like: let Claude Code, Cursor, VS Code or another MCP agent find, open, group and close your tabs. Needs the free anybrowser server on your computer.

## Description

Control your own browser with any AI agent you like.

anybrowser connects your everyday Firefox to an AI agent through the Model Context Protocol (MCP). A connected agent can list, open, focus and close windows and tabs, organise tabs into named and coloured groups, and move, pin, mute, duplicate and unload tabs. Preview a grouping plan before applying it, and undo the last plan to restore the previous layout.

Agents can also help you pick up earlier work: search your browsing history, list recently closed tabs and reopen them. They can search and organise your bookmarks, find and start downloads, see your most visited sites, search with your default search engine, and notify you when a task finishes. An agent can ask you to confirm something in a small popover in the page.

The agent cannot read or operate web pages in Firefox.

The setup page shows whether an agent is connected and gives the configuration for Cursor, VS Code, Claude Code and other MCP-compatible agents. A separate, free anybrowser MCP server runs on your computer, and the extension connects only to that server.

Only connect agents you trust: they can receive tab titles, URLs, history and bookmarks, and may send them to their model provider under their own privacy policy. An activity log on your device shows every call agents made.

The Firefox version sends no usage analytics.

Open source under the GNU Affero General Public License v3.0.

## Data collection

The manifest declares `browsingActivity` and `bookmarksInfo` as required: tab titles, URLs, history, downloads and bookmarks go to the local MCP server and from there to the agent the user chose. Nothing is sent to the developer.

## Source code

Answer **Yes** when asked whether the package is bundled or generated. Upload the source archive of the release tag from GitHub.

## Notes to reviewer

```
The extension lets an AI agent the user runs on their computer (an MCP client such as Claude Code, Cursor or VS Code) manage Firefox tabs, groups, history, bookmarks and downloads. It connects only to a local MCP server at ws://127.0.0.1:17373, which the user's agent starts. No account is needed.

BUILDING FROM SOURCE
Node.js 26 and npm, on Linux or macOS. In the source folder:
  npm ci
  npm run build:firefox -w anybrowser-extension
The package is written to packages/extension/dist-firefox. The release build also sets an analytics key, which the Firefox build does not use.

TESTING WITHOUT AN AI AGENT (Node.js 20 or later)
1. Install the add-on. Its setup page opens.
2. In a terminal, run:
   npx -y @modelcontextprotocol/inspector npx -y @anyusedev/anybrowser@latest
3. In the Inspector page, click Connect, then Tools > List Tools.
4. Run firefox_tabs_list to see the open tabs, then firefox_tabs_create with https://example.com. The setup page shows Connected.

EXPECTED LINT WARNINGS
- debugger and sessions.getDevices are reported as unsupported. The shared background script contains the Chrome code for them, and the extension refuses those calls in Firefox before they run.
- Two innerHTML assignments in the question popover assign fixed markup. The question's own text is set with textContent.

<all_urls> and scripting are used only to show the confirmation popover in the page when an agent asks the user a question.
```
