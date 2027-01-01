# Agent sessions

Several agent sessions can share the bridge at once, for example Claude Code in one project and Codex in another. The extension's setup page (click the gear button in the side panel or open the extension's options) shows one card for each session.

## What a card shows

- **Agent:** the name and version the MCP client reports for itself, such as `claude-code 2.1.80`.
- **Project:** the folder the agent is working in. Hover over it to see the full path.
- **Start time:** when the session started.
- **Last activity:** the last browser tool the session called, when, and how many calls it has made.
- **Browser profiles used:** each profile the session has used, most recent first, by name if it has one (see [profiles.md](profiles.md)). The one you are looking at is marked "this browser".
- **Dot:** green while the session has used a browser in the last two minutes.

Hovering over a card shows the session id and the bridge server version.

## Where the information comes from

**Session id and start time.** The process an agent starts is the launcher (see [updates.md](updates.md)). It creates a random session id and records the start time, then passes both to each worker it runs. A session therefore keeps its identity when the server updates itself in the background. While an old worker hands over to a new one, both briefly report the same session id, and the bridge shows only the newer one. The Claude Desktop bundle runs the worker without a launcher, so the worker makes up its own id.

**Project.** The server asks the agent for its workspace folders (MCP roots) after it connects, and asks again whenever the agent says they changed. The first local folder that is not the home folder or the filesystem root becomes the project, using the root's name if the agent gives one. Agents that don't share roots are covered by the server's working directory, because most agents start the server in the project folder. If that directory is the home folder or the filesystem root, no project is shown.

**Activity.** The bridge server that hosts the connection for all sessions sees every browser request, along with the session that sent it. For each session it records the time, the tool, a call count and the browser profiles used (up to eight). It sends the session list to every connected browser when a session joins or leaves and, at most four times a second, after browser activity. Activity is kept in memory only:
- It starts again when another server takes over hosting.
- It is forgotten when the session disconnects.

## Who may join

Sessions share the browser through the server that holds port 17373. Any program on the computer can reach that port, including programs of other user accounts. Servers therefore prove that they run as the same user, with a secret that only this user can read:

1. The first server to start writes a random secret to `~/.anybrowser/secret`. On Windows the folder is in the user's profile.
2. When a session joins, the server that holds the port sends a random challenge in the `X-Anybrowser-Challenge` header of its WebSocket answer.
3. The joining session first sends a `proof` message: the HMAC-SHA-256 of `<port>:<challenge>` with the secret as the key. The secret itself never leaves the file, and a proof is no use for another connection.

**For now, a session without a valid proof may still join.** The server only writes a line to its log. Servers up to 0.8.0 know no secret, and agents can keep them running for days. Once the three [supported releases](compatibility.md) all send a proof, the server can refuse sessions without one.

What this does not do:

- It does not stop a program that runs as the same user, which can read the file.
- It does not check who holds the port. A program that took it first can answer a session with anything it likes.
- It does not check the browser extension, which cannot read files. The server accepts extensions by the origin the browser reports.

`packages/server/src/secret.ts` and `server/internal/bridge/proof.go` do the same in both servers.

## Claude Desktop

Claude Desktop starts one bridge server for its chat and one for all of its Code sessions, rather than one for each session. Every Code session in the app therefore appears as the same agent session, with the same card. Desktop also restarts that server after a tool call fails or times out, which gives it a new session id. The browser chat copes with both because each agent passes its own `agentSessionId` on chat calls, as [chat.md](chat.md#which-agent-a-conversation-belongs-to) explains.

Desktop's Code sessions also keep the tool list they got when Desktop started the server. They ignore the `notifications/tools/list_changed` that the server sends after updating itself, so new tools appear only after the server restarts, for example after turning the extension off and on under **Settings → Extensions**.

## Privacy

Session details stay on your computer: the bridge sends them to the extension over `127.0.0.1`, and the extension shows them and saves them with each call in the [activity log](activity-log.md). Usage analytics still include only the agent's name and version, never the project or session id. See [PRIVACY.md](../PRIVACY.md).
