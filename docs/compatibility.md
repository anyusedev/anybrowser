# Compatibility between releases

The extension and the MCP server update at different times, so each release of one has to work with the releases of the other that people still run. Presubmit tests this on every pull request, and [Publish Release and Publish npm package](npm-publishing.md) test it again before they publish anything.

## What is promised

Each side works with the last three releases of the other, starting from 0.7.0:

- The next server works with the three previous extensions.
- The next extension works with the three previous servers.
- Agent sessions on any of those servers and on the next one can share a browser.
- A running session on any of those servers can update itself to the next one.

The previous releases are the three newest with a lower version than the side being tested. Patch releases count too. If the other side has already made later releases, those are tested as well. For example, when the npm package 0.11.0 is out and the extension on `main` is still 0.11.0, the extension is tested with the servers 0.11.0, 0.10.0, 0.9.0 and 0.8.0.

Versions before 0.7.0 are not covered, so the promise grows to three releases as new ones come out.

`SUPPORTED_RELEASES` in `packages/protocol/src/constants.ts` sets how many releases are promised. The tests use it, and so does the rule for how long something in the extension API [stays deprecated](protocol.md#marking-when-something-changed). `FIRST_SUPPORTED_RELEASE` in `compatibility/releases.ts` is 0.7.0.

## Which version numbers matter

| Number | Where it is | What uses it |
| --- | --- | --- |
| Release version, such as 0.8.0 | `package.json` of the extension and of the server | The checks on this page pick the releases to test by it. While running, neither side refuses the other because of it. The server uses it to pick the newest host for a shared browser, to find updates, and in messages that ask the user to update. |
| Bridge protocol version, `PROTOCOL_VERSION` | `packages/protocol/src/constants.ts` | On a JSON connection, as in 0.7.0, the server disconnects an extension that has another number. It has always been 1, and raising it would break this promise. Typed connections do not send it. |
| API package version, such as `v1` | The `.proto` packages | The extension lists the services it has, and the server calls only those. A breaking change gets a new package next to the old one; see [protocol.md](protocol.md#compatibility). |

## What agents are told

The server offers every agent the same tools, whichever extensions are connected, because one session can use several browsers at different versions. It works out what each extension lacks from its version and the [lifecycle marks](protocol.md#marking-when-something-changed) in the extension API, so this also works for extensions that are already released. The code is in `packages/protocol/src/availability.ts` and `packages/server/src/outdated.ts`.

| Difference | What the agent gets |
| --- | --- |
| The extension lacks some tools or arguments | `browser_status` lists them in that browser's `missingTools` and `missingArguments`, with a `notice` on how to update. The first result from that browser names them once, for agents that never ask for the status. Nothing is added when nothing is missing. |
| A tool the extension does not have yet | An error with both versions and the tool's name. It asks the user to restart the browser, or to use the Mac App Store for Safari. |
| A tool the extension no longer has | The same, but it says that the extension is newer and asks the user to restart the agent session, which updates the server, after updating the plugin if the server came from one. |
| An argument, or a value such as a colour, that the extension does not have | The server sends nothing and names the argument or value, so the agent can call again without it. |
| An argument that only the extension knows is gone | The extension does nothing and answers that it does not know every argument. |
| An argument the server does not know, from an agent with an outdated tool list | The server names it and lists the arguments the tool takes. |
| A result field the extension does not send | The field is left out, rather than shown as `false`, `0` or an empty list. |
| A result field the server does not know | It is ignored. |

If a server from before these rules (0.8.0 or earlier) meets a newer extension, its own messages are used. It always says that the extension is the older one.

## The checks

| Presubmit job | Command | What it does |
| --- | --- | --- |
| Compatibility / With the released extension | `npm run test:compatibility -- extension` | Runs the end-to-end tests with the released extension and this checkout's server |
| Compatibility / With the released server | `npm run test:compatibility -- server` | Runs them with the released server and this checkout's extension |
| Compatibility / API definitions | `npm run test:compatibility:api` | Compares the [extension API](protocol.md) with the one in each release |

The jobs are part of `.github/workflows/presubmit.yml`. Each release is tested in a job of its own, such as **Compatibility with server 0.8.0**, so testing more releases does not make presubmit much slower. The two end-to-end checks in the table pass when all of their releases pass. The rules of `main` require the three checks by name, so update the rules when you rename one.

Both publish workflows run the same checks, with the releases one after another. All of them share their steps through `.github/actions/compatibility`.

`npm run test:compatibility` runs both end-to-end directions. It also runs the released extension with the [Go server](go-server.md), and `servers.test.ts` with the released server and the Go server sharing a browser, so it needs Go. Add a version after `extension` or `server` to test only that release, and a test file's path to run only that file. The commands need the [GitHub CLI](https://cli.github.com), signed in, to list the releases.

The released extension is the zip attached to the GitHub release, which is what the Chrome Web Store gets. The only change is the port: the harness replaces 17373 in `background.js` with the test's own port. The released server is the npm package. It runs without its launcher, so it does not update itself during a test.

### End-to-end tests

These are the same tests as `npm run test:e2e`, so a new test also covers compatibility. Chromium and the simulated Safari always run. Firefox runs once the released version is 0.8.0 or later, the first with Firefox support. The theme and localisation tests are left out, because they only look at the extension's own pages.

`e2e/connection/changedRelease.test.ts` covers changes that no release has made yet. It builds a copy of this checkout as version 99.0.0 with a tool, an argument, an enum value or a result field added or removed, and checks what the agent is told. Here, it runs a changed server with each released extension, and a changed extension with each released server. In the normal end-to-end run, both meet this checkout.

Three files in `e2e/compatibility/` run only here:

| File | What it covers |
| --- | --- |
| `servers.test.ts` | Sessions on the released server and on this one sharing a browser: this one takes the bridge over, the released one works through it and takes over again when it ends, and a released server joins a running newer one. |
| `launcher.test.ts` | A released launcher finding a newer version and switching to this server in the middle of a session. A local stand-in for the npm registry and `npx` offers this checkout's build. It takes over a minute, because the launcher first checks after one. |
| `extensionUpdate.test.ts` | Updating the released extension to this one in the same browser profile, which keeps the profile's id and name. |

### API definitions

`compatibility/apiChanges.ts` compares the `.proto` files with those in each release. It fails when:

- a service, method, field or enum value that the release had is gone or has another number, unless the release already says in `removed_in` when it goes, because that is how a released server knows that a newer extension lacks it,
- something the release does not have has no `since`, or a `since` that the released extension already reached, because the server would then think that extension has it,
- a field changed its type, or changed between `optional` and required,
- a message that the release knows has a new field that is not `optional`, which the release would never send.

New names for messages, fields and enum values are fine, because they are sent as numbers. The check finds the files through the extension's release tag and the commit npm recorded for the server. Version 0.7.0 has no `.proto` files, so the check has nothing to compare until 0.8.0 is released.

## When a check fails

Either keep the old behaviour next to the new one until no supported release needs it, as [protocol.md](protocol.md#compatibility) describes, or, if the test covers something the released version never had, say so in the test:

```ts
it.skipIf(extensionIsBefore('0.8.0'))('opens the activity log', ...);
```

`extensionIsBefore` and `serverIsBefore` in `e2e/support/harness.ts` are false in the normal end-to-end run. Use them only for something that is new in that version, or whose text or look changed in it. Never use them to get past a feature that worked in the release. Prefer a condition on one expectation to skipping the whole test, and remove conditions for versions that are no longer tested.

## What the checks cannot see

- **Releases older than the promise.** They may work, but nothing tests them.
- **What is live in the stores.** A release can wait for review for days while later ones are tagged. Check the live versions before publishing, as [npm-publishing.md](npm-publishing.md#release-order) says.
- **Real Safari**, as [testing.md](testing.md#safari) explains.
- **A released tool that no test calls.** The tests check that the released server offers no tool this checkout lacks, but not every parameter.
