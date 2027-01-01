# Asking the user in the browser

`browser_ask_user` lets the agent ask you to confirm something without you switching back to its window. The question appears on top of the tab the agent is working in, and your click goes straight back to the agent.

The agent uses it for yes or no decisions about what it is about to do, such as submitting a form, sending a message, buying something or deleting something. If a [browser chat](chat.md) is open, the agent asks there instead, where it can add [buttons](chat.md#buttons) too.

## What you see

- The tab comes to the front and its window gets focus.
- The question appears near the top right corner, or the top left in right-to-left languages. In Chrome and other Chromium browsers it is a small window of anybrowser's own. In Safari and Firefox it is a popover in the page. Both show which agent is asking, the question and two buttons: **Cancel** and a confirm button, which the agent can label, such as **Submit order**. The window also shows the address of the website the question is about.
- In Chrome and Firefox, a desktop notification also appears. Clicking it brings you to the tab. In Chrome it stays until you answer; Firefox has no option for that, so it goes away when the system decides.
- Drag the window or the popover by its top bar to move it out of the way.
- After you click, it says what was sent to the agent, then closes.
- Closing the window without an answer counts as **Cancel**.

The question follows your system's light or dark mode, not the website's, with the same colours as the setup page and chat panel. For the popover, `ask.ts` passes in `packages/extension/src/theme.css` with `:root` changed to the card, so the website's own CSS cannot change those colours. Its own text, such as "claude-code asks" and the default button labels, is in the extension's language (see [Localisation](localisation.md)). The question and any button labels the agent chose are in whatever language the agent wrote them.

The buttons ignore clicks for the first moment after the question appears, so a click meant for the page does not land on them by accident. In the window, they also ignore a click from a mouse that has only just come over it, and a key pressed just after it got the focus. This stops a page that covers the window and then disappears from catching your click.

## What the agent gets back

The tool waits for your answer and returns one of:

| answer | meaning |
| --- | --- |
| `confirmed` | You clicked the confirm button. Only this lets the agent go ahead. |
| `cancelled` | You clicked **Cancel** or closed the window. |
| `navigated` | The tab went to another address before you answered, so the question is gone. In Safari and Firefox, reloading the page does the same. |
| `tabClosed` | You closed the tab. |
| `timeout` | Nobody answered within `timeoutSeconds` (2 minutes by default, at most 10). The question is removed. |
| `expired` | The browser lost the question, for example because the extension restarted. |

Each answer comes with a `next` line telling the agent what to do with it.

## Parameters

| parameter | |
| --- | --- |
| `browser` | `chrome`, `safari` or `firefox`. Required, because tab ids only mean something within one browser. Instance names are per browser too, so `instance` alone cannot pick the browser. |
| `message` | The question, saying what will happen on confirm. |
| `title` | Optional short question shown in bold above the message. |
| `confirmLabel`, `cancelLabel` | Optional button labels. Default **Confirm** and **Cancel** in the extension's language. |
| `tabId` | Optional. Defaults to the active tab. |
| `instance` | Optional, as for the other tools, when several instances of the browser are connected. |
| `timeoutSeconds` | Optional, 1 to 600. |

A tab shows one question at a time. Asking again in a tab that is still waiting fails.

## How it works

The server shows the question with `ask.show`, then asks the extension for the answer with `ask.wait` in rounds of up to 20 seconds, sending MCP progress notifications in between so the agent's client keeps waiting. When the agent's call is cancelled or times out, the server sends `ask.cancel` and the question is removed.

### Only you can answer

An agent must not be able to answer its own question. How the question is shown depends on what agents can do in that browser:

- **Chrome and other Chromium browsers.** Agents have page tools here: they can read a page, click, type and send DevTools commands. Until 0.9.0 the question was a popover in the page, and an agent could confirm it with any of these. So the question is now a window with a page of the extension, `packages/extension/src/ask/`, which `packages/extension/src/background/askWindow.ts` opens. Page tools and DevTools commands refuse the extension's own pages, and while the question is open every tool that names its window or tab is refused, so an agent cannot move it under your mouse, close it or navigate it. The background script takes an answer only over a connection from that window, one connection per question, so a copy of the page that an agent opens cannot answer. It needs no new permission and does not start Chrome's debugging banner.
- **Safari and Firefox.** Agents have no page tools here, so the question stays a popover in the page. `popover.ts` holds it and `ask.ts` injects it with `scripting.executeScript`. The Safari and Firefox builds add the `scripting` permission and ask for access to websites (`<all_urls>`), which Safari lets you grant per website. A question in a tab on a website you have not allowed fails. Firefox also shows the desktop notification, without the `requireInteraction` option that it rejects; `notificationOptions` in `packages/extension/src/background/traits.ts` removes it.

The popover is a closed shadow root at the end of the page. Its script runs in an isolated world, separate from the page's own scripts, and keeps the answer there. The page's scripts cannot read the answer or set it, and the buttons only accept clicks that the browser marks as coming from the user (`event.isTrusted`), so a page cannot confirm for you. The popover's script cannot call `chrome.i18n`, so `ask.ts` translates its text with `t()` and passes it in, together with the text direction. The window gets the same text.

The extension reads the answer every quarter of a second while the server waits. When the popover's isolated world has gone, or the tab behind the window has another address, the answer is `navigated`. A change after the `#` does not count.

## Limits

- **The agent decides whether to ask.** The answer shows that you agreed, but nothing makes an agent ask before it acts.
- **Control of the whole computer.** An agent that can move your mouse through another program, or run commands on your computer, can click any window, including this one.
- **In Safari and Firefox the website can see the question.** The popover is part of the page, so the website can read its text or remove it. The agent must not put secrets in it. If the page removes it, the answer is `navigated`.
- **Some pages in Safari and Firefox cannot show it**, such as `about:` pages, addons.mozilla.org and extension pages. The tool then fails and the agent asks elsewhere.
- **Focus.** Some operating systems do not let the browser take focus from the agent's window. The tab still comes to the front within the browser, and in Chrome and Firefox the notification tells you a question is waiting.
- **Restarts.** Questions are kept in memory. If the extension restarts or updates while one is open, the agent gets `expired` and asks again.
