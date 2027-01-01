# Mac App Store Submission

Copy for App Store Connect. Review it against the build and the [privacy policy](../../PRIVACY.md) before each submission. Release procedure: [Mac App Store releases](../../docs/safari-app-store.md).

## App information

| Field | Value |
| --- | --- |
| Name (30 characters) | anybrowser: empower your agent |
| Subtitle (30 characters) | Let AI agents use Safari tabs |
| Bundle ID | dev.anyuse.anybrowser |
| SKU | anybrowser |
| Primary category | Developer Tools |
| Secondary category | Productivity |
| Price | Free |
| Availability | Every country or region except China mainland, which needs AI-generated content and security filings |
| EU trader status | Not a trader under the Digital Services Act |
| Content rights | Does not contain, show or access third-party content |
| Privacy policy URL | https://github.com/anyusedev/anybrowser/blob/main/PRIVACY.md |
| Support URL | https://github.com/anyusedev/anybrowser/issues |
| Marketing URL | https://github.com/anyusedev/anybrowser |
| Copyright | 2026 Lan Xiao |

## Promotional text (170 characters)

Let Claude Code, Cursor, VS Code or any MCP agent list, open, navigate, move and close your Safari tabs through a bridge that runs on your Mac.

## Keywords (100 characters)

```
mcp,ai agent,model context protocol,tabs,windows,automation,llm,assistant,developer tools,agents
```

## Description (4,000 characters)

Control your own browser with any AI agent you like.

anybrowser connects your everyday Safari to an AI agent through the Model Context Protocol (MCP). Ask your agent to find the tab you had open, open a set of pages for a task, tidy tabs between windows or close what you no longer need.

A connected agent can:
• list your Safari windows and tabs, with their titles and URLs
• open new tabs and navigate tabs to a page, back or forward
• move tabs within and between windows
• close tabs you ask it to close

anybrowser works with Claude Code, Claude Desktop, Cursor, VS Code and other MCP-compatible agents. It needs the free anybrowser MCP server, which your agent runs on your Mac with Node.js. The app's setup page shows the one-line configuration for each agent and turns green when an agent connects. Several agents can share one Safari at once, and Chrome can connect alongside it.

Your tabs stay between Safari and the agent you choose. The extension talks only to the bridge on your own Mac; the agent you connect may send what it receives to its model provider under its own privacy policy, so connect only agents you trust. Safari only lets the extension read the titles and URLs of websites you allow.

Anonymous usage statistics, which never include titles, URLs or page content, can be turned off on the setup page.

Open source under the GNU Affero General Public License v3.0.

## What's New

Write per release from the GitHub release notes, mentioning only what changed for Safari.

## App Privacy

Answer **Yes, we collect data from this app**, and declare only the usage analytics described in the privacy policy. Tab titles and URLs go to the bridge on the user's Mac and to the agent the user chooses, not to the developer, so they are not collected in App Store terms.

| Data type | Use | Linked to the user | Used for tracking |
| --- | --- | --- | --- |
| Usage Data: Product Interaction | Analytics | No | No |
| Diagnostics: Performance Data | Analytics | No | No |
| Diagnostics: Other Diagnostic Data | Analytics | No | No |

Product interaction covers setup page events, tool names and counts. Performance data covers tool call durations. Other diagnostic data covers the fixed error categories. The random install identifier only links events to each other, not to a person or account, so the data is not linked to the user.

## Age rating

Answer **None** or **No** to every question, including Unrestricted Web Access: the app shows only its own setup screen, and browsing happens in Safari. The result is 4+.

## App Review Information

Sign-in required: No.

Notes:

```
anybrowser is a Safari web extension that lets an AI agent the user runs on their Mac (an MCP client such as Claude Code, Cursor or VS Code) list, open, navigate, move and close Safari tabs. The app itself only shows how to turn the extension on.

The extension connects to a local MCP server on 127.0.0.1:17373, which the user's agent starts. To test without an AI agent, use the official MCP Inspector, which needs Node.js 20 or later:

1. Open the app, click the button, and turn on anybrowser in Safari Settings > Extensions. Allow it on all websites so it can read tab titles and URLs.
2. In Terminal, run:
   npx -y @modelcontextprotocol/inspector npx -y @anyusedev/anybrowser@latest
3. In the Inspector page that opens, click Connect, then Tools > List Tools.
4. Run safari_tabs_list to see the open Safari tabs, then safari_tabs_create with a URL such as https://example.com to open a tab. The extension's toolbar icon turns green while connected; click it to see the setup page and the connected session.
```

## Screenshots and app preview

Upload the files in [`store/listing/safari/`](../listing/safari) under the macOS version's App Previews and Screenshots, in the order of the numbers in their names. Do not reuse the Chrome Web Store files: they show tab groups and page tools that Safari does not have. After uploading a preview, pick a poster frame that shows the browser window.

The files come from `npm run store:assets`; see [Store assets](../../docs/store-assets.md), which also says what in them is captured and what is drawn.
