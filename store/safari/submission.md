# Mac App Store Submission

Copy for App Store Connect. Review it against the build and the [privacy policy](../../PRIVACY.md) before each submission. Release procedure: [Mac App Store releases](../../docs/safari-app-store.md).

## App information

| Field | Value |
| --- | --- |
| Name (30 characters) | anybrowser: empower your agent |
| Subtitle (30 characters) | Give AI agents your Safari |
| Bundle ID | dev.anyuse.anybrowser |
| SKU | anybrowser |
| Primary category | Developer Tools |
| Secondary category | Productivity |
| Price | Free |
| Availability | United States, United Kingdom, Canada, Australia, New Zealand, Ireland, Singapore, Hong Kong, Macau and Taiwan. More countries follow gradually. China mainland needs AI-generated content and security filings first |
| EU trader status | Not a trader under the Digital Services Act |
| Content rights | Does not contain, show or access third-party content |
| Privacy policy URL | https://github.com/anyusedev/anybrowser/blob/main/PRIVACY.md |
| Support URL | https://github.com/anyusedev/anybrowser/issues |
| Marketing URL | https://github.com/anyusedev/anybrowser |
| Copyright | 2026 anyuse.dev |

## Promotional text (170 characters)

Too many tabs? Let your AI agent sort them out. It finds the one you lost, opens what you need and closes the rest, right in your own Safari. Works with any MCP agent.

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

anybrowser works with Claude Code, Claude Desktop, Cursor, VS Code and other MCP-compatible agents. It needs the free anybrowser server, which your agent runs on your Mac. The setup page walks you through connecting your agent and turns green when it connects. Several agents can share one Safari at once, and Chrome can connect alongside it.

Your tabs stay between Safari and the agent you choose. The extension talks only to the bridge on your own Mac; the agent you connect may send what it receives to its model provider under its own privacy policy, so connect only agents you trust. Safari only lets the extension read the titles and URLs of websites you allow.

Anonymous usage statistics, which never include titles, URLs or page content, can be turned off on the setup page.

Open source under the GNU Affero General Public License v3.0.

## What's New

Write per release from the GitHub release notes, mentioning only what changed for Safari.

## App Privacy

Answer **Yes, we collect data from this app**, and declare only the usage analytics described in the privacy policy. Tab titles and URLs go to the bridge on the user's Mac and to the agent the user chooses, not to the developer, so they are not collected in App Store terms.

| Data type | Use | Linked to the user | Used for tracking |
| --- | --- | --- | --- |
| Location: Coarse Location | Analytics | No | No |
| Usage Data: Product Interaction | Analytics | No | No |
| Diagnostics: Performance Data | Analytics | No | No |
| Diagnostics: Other Diagnostic Data | Analytics | No | No |

Coarse location covers the country and continent that PostHog looks up from the IP address; nothing more precise is stored. Product interaction covers setup page events, tool names and counts. Performance data covers tool call durations. Other diagnostic data covers the fixed error categories. The random install identifier only links events to each other, not to a person or account, so the data is not linked to the user.

## Age rating

Answer **None** or **No** to every question, including Unrestricted Web Access: the app shows only its own setup screen, and browsing happens in Safari. The result is 4+.

## App Review Information

Sign-in required: No.

Keep terminal commands out of these notes. The first submission asked reviewers to run the MCP Inspector with `npx`, and App Review stopped to ask why users need that command (guideline 2.1). The paragraph about the earlier entry is only needed for 0.8.0.

If App Review asks for a way to test without an AI agent, reply with these steps, which need Node.js 20 or later: run `npx -y @modelcontextprotocol/inspector npx -y @anyusedev/anybrowser@latest` in Terminal, click **Connect** in the page that opens, then **Tools > List Tools**, and run `safari_tabs_list`.

Notes:

```
anybrowser is a Safari web extension. It lets an AI agent the user already has on their Mac, such as Claude Desktop, Claude Code, Cursor or VS Code, list, open, navigate, move and close Safari tabs. The app itself only shows how to turn the extension on. It does not download, install or run any other software.

The extension works together with the free, open source anybrowser server, which the user adds to their own agent. The extension connects to it only on the same Mac, at 127.0.0.1:17373.

To test with Claude Desktop, which needs no Terminal:

1. Open the app, click the button, and turn on anybrowser in Safari Settings > Extensions. Allow it on all websites so it can read tab titles and URLs.
2. Click the extension's toolbar icon to open its setup page. It shows how to connect each agent. Choose Claude Desktop, download the file and open it.
3. The toolbar icon turns green when the agent connects. Ask it: "Which tabs do I have open in Safari?", then "Open https://example.com in a new Safari tab".

If you would rather test without an AI agent, please reply and we will send steps for that.

This app replaces our earlier entry, Apple ID 6837496354, because the bundle ID changed. In that review you asked why users need to run an npx command. They don't: it was only a way to test without an AI agent, and the steps above no longer use it.
```

## Screenshots and app preview

`npm run store:assets -- --store safari` writes these files to `store/assets/out/safari/`. Upload them under the macOS version's App Previews and Screenshots. Do not reuse the Chrome Web Store files: they show tab groups and page tools that Safari does not have.

- `1-setup.png`: 1280x800, the built setup page in its Safari wording, connected to one agent session.
- `2-tabs.png`: 1280x800, an agent opening and closing Safari tabs with the `safari_*` tools.
- `app-preview.mp4`: 1920x1080 H.264 with a silent stereo AAC track, about 20 seconds. It plays both scenes between an opening and a closing title card. App Store previews must last 15 to 30 seconds, and the script fails if the video falls outside that range. Pick a poster frame from the first scene after uploading.

The script needs neither the bridge nor a running agent. It loads the real built setup page in Playwright's Chromium, posing as Safari through `e2e/support/safari/setupPage.ts`, with a stubbed background that reports one connected session. The tabs scene is drawn in HTML from fixed text in `store/assets/safari.ts`, in three states: the old search tabs, the new pages opened beside them, and the new pages alone. Both use the caption, window, chat and video templates of the Chrome Web Store assets; see [Store assets](../../docs/chrome-web-store.md#store-assets).
