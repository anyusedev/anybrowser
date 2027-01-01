# Activity log

The extension records every call agents make to the browser, so you can check what they did and investigate if something looks wrong. The log stays on your device.

Open it from **Activity log** under Privacy on the setup page. New calls appear as they arrive. Select one to see everything recorded about it.

## What an entry holds

| Field | What it tells you |
| --- | --- |
| `time`, `durationMs` | When the call arrived and how long it took. |
| `tool`, `method` | The tool the agent used, and the bridge method behind it. |
| `agent` | The name and version the agent reports for itself, its session id and start time, its project folder and the bridge server version. `null` when the call did not say. For an agent that came through [anyuse](anyuse-connection.md), the project is "anyuse" and its path is the server's host. |
| `tabs` | The title and URL of each tab the call acted on, as they were before it ran, or of the tab it opened. Up to 50. |
| `params` | What the agent asked for: addresses, search words, scripts, DevTools commands, chat messages, questions to you. Cut after 100,000 characters, with the full length noted. |
| `outcome`, `error` | `succeeded`, `failed` with the error, or `unfinished` when no result was recorded. |
| `resultLength` | How many characters the call returned to the agent. A large number means a lot of data left the browser. |
| `answer` | Your answer, when an agent asked you to confirm something. |

An entry is written when the call arrives, before it runs, and completed when it ends. A call cut off by a crash or a closed browser stays in the log as not finished. Calls the extension refuses, such as unknown tools, are recorded as failed.

## What it leaves out

- **Results.** Page contents, screenshots, history, cookies and your chat replies are not copied into the log, only their length.
- **Typed text.** Text sent with the typing tools or DevTools input commands is replaced by its length, because it can be a password. Text inside a script or another parameter is recorded.
- **Private windows.** For a call that acts only in an incognito or private window, the log keeps the tool, agent, time and outcome, but no title, URL, parameters or error message.
- **Empty polling.** While an agent waits for your chat reply or your answer to a question, it asks again every few seconds. Those checks are recorded only when they bring something back or fail.
- **The live view.** Pictures sent to the [live view](live-view.md) and what you click or type in it are not recorded, except when it fails, and then without the text. Taking over and handing back are recorded, and so are agents' calls that failed because you had control.

## Investigating a suspected breach

1. Export the log first. Entries are deleted when they reach the age limit.
2. Look for agents, projects or session ids you do not recognise, and for calls at times you were not working.
3. Search for a site by its address. Search matches every word, anywhere in an entry.
4. Look closely at `page_evaluate`, `cdp_send`, `history_search`, `downloads_download` and `tabs_create`, and at large `resultLength` values.
5. Look for **Log cleared**. Clearing the log leaves that entry behind.

The agent's name and project are what the agent reports. The log cannot prove who sent a call.

## Keeping and removing entries

Entries are kept for 7 days. Choose 1, 7, 30 or 90 days on the page. The extension removes older entries when it starts, every hour, and when you change the setting. **Export** downloads everything as JSON. Removing the extension deletes the log.

## Protection from agents

Page tools and DevTools commands refuse to act on the extension's own pages, so an agent cannot use them to read or clear the log. The window with [a question for you](asking.md#only-you-can-answer) is protected in the same way. The DevTools commands `Page.addScriptToEvaluateOnNewDocument` and `Page.addScriptToEvaluateOnLoad` are refused everywhere, because a script added that way would follow a tab to those pages.

This is not a tamper-proof record. Programs running on your computer with access to your browser profile can change or delete the log, and a full disk can stop new entries from being saved.

## How it works

`packages/extension/src/background/audit.ts` wraps the dispatch of every bridge request and decides what to record. `auditStore.ts` keeps entries in IndexedDB, ordered by time. `ownPages.ts` holds the page protection. The page is `packages/extension/src/audit/`. A failure to write to the log never stops a call.
