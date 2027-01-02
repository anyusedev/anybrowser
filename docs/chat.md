# Chatting with your agent from the browser

The chat panel lets you keep talking to an agent from your browser, so you don't have to switch back to the agent's window between steps. The agent posts its progress, results and questions there, and your replies go straight back to it. In Chrome the chat is in the side panel, and in Firefox it is in the sidebar.

## Start a chat

Start it from the agent, once:

- run the server's `continue_in_browser` prompt (in Claude Code, type `/continue_in_browser` and pick it from the list), or
- tell the agent "let's continue in the browser chat".

The agent posts a message with `browser_chat_send`. The toolbar button shows a badge with the number of messages you haven't read. If no chat panel is open, a desktop notification also appears. Clicking the toolbar button opens the chat panel, and clicking it again closes it. The gear button at the top of the panel opens the setup page.

Chrome opens and closes the panel itself once the extension's background script has run for the first time. A click before that reaches the extension, which opens the panel too. In both browsers, the setup page opens instead only if the browser refuses to open the panel.

Browsers only let an extension open its panel after you click something, so the agent can't open it for you. In Firefox, clicking the notification doesn't count: it brings the window to the front, and you then click the toolbar button.

Firefox puts the button of a new extension in its Extensions menu, the puzzle piece. To keep the button and its badge in view, click the gear next to anybrowser in that menu and choose **Pin to Toolbar**. **View > Sidebar > anybrowser** opens the chat too.

## Which browser shows the chat

If only one browser with the chat is connected, the chat opens there. With Chrome and Firefox both connected, it opens in the one whose tools the agent used last. If the agent has used neither, its first chat call fails with a message that asks it to choose, and it calls again with `browser` set to `chrome` or `firefox`. Later calls stay on the same browser. A browser whose extension is too old for the chat is only used when no other has it.

## Which agent a conversation belongs to

Each chat call carries an `agentSessionId` and an `agentSessionName` that the agent chooses itself:

- **agentSessionId** is any stable string: the agent's own session id if it knows one, or a random UUID it makes up on its first chat call. It passes the same value on every later call.
- **agentSessionName** is a short name the user will recognise, such as the task the agent is working on. It titles the conversation in the panel.

The extension keeps one conversation per `agentSessionId`. The MCP connection can't identify the agent session on its own:

- **Shared servers:** Claude Desktop starts one bridge server for all of its Code sessions. Every Code session reports the same client name and the folders of all sessions together, and its tool calls carry nothing that tells sessions apart.
- **Restarts:** the server gets a new session id whenever the client restarts it.

An id the agent chooses and repeats covers both cases.

Older servers send no `agentSessionId`. Their conversations are keyed by the bridge's session id instead, as before.

## Talking in the panel

- **Enter** or the send button sends your message and **Shift+Enter** starts a new line. The message box grows as you write.
- The status line under the title shows whether the agent is **waiting for your reply**, **reconnecting** (its connection dropped a moment ago), **disconnected** (its session has closed) or the chat has **ended**. When the agent is connected but not waiting, it shows when the agent last checked this chat. The line never shows browser tools, because several agent sessions can share one connection and a tool call does not say which of them made it. The [setup page](sessions.md) lists that activity for each connection.
- You can write while the agent is working. Messages wait until it next checks the chat. Each one shows **not read yet** until the agent reads it, then **read by the agent**.
- Each agent session has its own conversation. With several, the title becomes a list: pick a conversation from it. The list shows how many new messages each has, and a number next to the title counts the new messages in the other conversations. The panel stays on the conversation you are reading when another agent writes, until that conversation is over. Open chats come first, and chats that ended or whose agent disconnected are under **Past chats**.
- The button next to the title is **End chat** while the chat runs and **Remove** once it is over. Once a chat is over, the message box is replaced by a note on how to chat again.
- **End chat** tells the agent the chat is over. It stops using the chat tools and finishes its turn in its own window. Asking the agent to continue in the browser starts the conversation again.
- **Remove** deletes a conversation that has ended or whose agent has disconnected.

## Buttons

When the agent asks for a decision, it can put up to six buttons under its message, such as **Submit** and **Not yet**. Clicking one sends its label as your reply, so you don't have to type it. You can always type something else instead.

- The button you chose stays highlighted, and your reply appears below it. Each message takes one click.
- If you type a reply, the buttons stay until the agent writes again. After that the conversation has moved on, so they turn grey. This keeps a button for an old version of a question from being clicked by mistake.
- A question with buttons stays open while you answer another one with a click, so the agent can ask several things at once.
- Buttons ignore clicks for the first moment after the conversation changes, so a click meant for something else does not land on them by accident.

The agent passes them as `buttons` to `browser_chat_send`, each with a `label` and, for the main choice, `primary`. A click comes back like any other message, with the label as its `text` and the start of the agent's message in `clickedButtonIn`, so the agent can tell which question you answered.

Buttons need version 0.9.0 of the extension. With an older one, the agent is told to send the message without them, as [compatibility](compatibility.md#what-agents-are-told) describes.

## Appearance

The chat panel and the setup page follow the system's light or dark setting, which the browser also passes to its side panel or sidebar. They share one set of colours, defined in `packages/extension/src/theme.css`.

## How the agent hears you

MCP only lets the agent ask the server for things. The browser can't send the agent a message on its own, so the agent has to keep checking the chat:

1. `browser_chat_send` posts the agent's message and, by default, waits for your reply. The reply is the tool's result.
2. If no reply arrives within `timeoutSeconds` (50 by default), the tool returns with none and the agent calls `browser_chat_receive` to keep waiting. The default stays under 60 seconds because many MCP clients stop a tool call after a minute. Claude Desktop does, and it then restarts the server, which also starts a new agent session. An agent whose client allows longer calls can pass up to 600.
3. While a chat is open, every other browser tool result ends with a line such as "The user sent a new message in the browser chat" when you have written something the agent hasn't read. The agent can then read it in the middle of a task.

Behind the tools, the server asks the extension for new messages in rounds of up to 20 seconds and sends MCP progress notifications between rounds. A message is handed to the agent again until the server confirms the agent read it, so a cancelled tool call doesn't lose it.

The server confirms what the agent read by sending a cursor: the number of the last message it read, and the id of the conversation that number belongs to. It sends the cursor when it waits for messages and also when it posts one, since an agent that writes back has read what came before. A new server starts without a cursor, so it may be handed the last messages again if the agent read them but hadn't confirmed it yet. Each conversation gets a new id when it is created, so if the browser restarts or the conversation is removed while the agent session keeps running, the extension sees that the cursor belongs to a conversation that is gone and hands over the new conversation's messages from the start. The server then follows the new id. A server that sends no id gets the same treatment when its cursor is past the last message in the conversation.

## When the agent's connection drops

An agent's MCP client can restart the bridge server in the middle of a chat. Claude Desktop does this after any tool call that fails, including one that it stopped after 60 seconds. The new server is a new agent session with a new id.

When the agent passes its `agentSessionId`, its next chat call finds the same conversation, whichever server session it comes through. Until then, and for conversations without an `agentSessionId`, the extension does not close the conversation straight away when its session leaves:

1. For 10 minutes the panel shows the agent as **reconnecting**. You can keep writing, and your messages wait for the agent.
2. A conversation without an `agentSessionId` moves to a new session from the same agent if one joins in that time. The same agent means the same client name, such as `claude-code`, and the same project folder. The new session's first chat call then gets the messages the old one had not read.
3. After 10 minutes without such a session, the panel shows the agent as **disconnected**.

For conversations without an `agentSessionId`, that match is a best guess: two sessions of the same agent in the same folder look alike, so the conversation goes to whichever one uses the chat first.

## Limits

- **The agent must be listening.** If the agent ends its turn instead of calling a chat tool, your messages wait in the panel until something makes it check again: you, in its own window, or the next browser tool it uses. The panel then shows when the agent last checked the chat instead of that it is waiting.
- **Permission prompts still appear in the agent's window.** If your agent asks before each tool call, you still switch back to approve them. Allowing this server's tools in your agent avoids that, and the agent then asks for confirmations in the chat.
- **A long chat is one long agent turn.** The agent's context grows with every message. Some agents limit how many tool calls a turn can make, and then pause until you tell them to continue in their own window.
- **Not in Safari.** Safari has no side panel or sidebar for extensions. The chat tools report this when only Safari is connected.
- **Firefox needs version 0.9.0 of the extension and the server.** With an older extension, the agent is told to continue in its own window.
- With several profiles of one browser connected, the chat uses the instance the session last used, or the one passed as `instance`.

## Where messages are kept

Conversations are kept in the extension's session storage. They stay in memory, and the browser clears them when it quits. They are carried over when the extension updates itself, as [updates](updates.md#what-survives-an-update) describes. Each conversation keeps its last 500 messages. The extension keeps the 20 most recently used conversations, and drops a conversation a day after it ended or its agent disconnected.

Your messages go only to the agent session the conversation belongs to, through the local bridge. Each message includes the title and URL of the tab you were looking at when you sent it, so the agent knows what "this page" means. Chat text is never included in usage analytics. See the [privacy policy](../PRIVACY.md).

Only extension pages can read the conversation or type into it; web pages cannot.
