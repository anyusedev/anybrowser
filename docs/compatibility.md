# Compatibility between releases

The extension and the MCP server update at different times, so each release of one has to work with the releases of the other that people still run. Presubmit tests this on every pull request, and [Publish Release and Publish npm package](npm-publishing.md) test it again before they publish anything.

## What is promised

Each side works with the previous release of the other:

- The next server works with the previous extension.
- The next extension works with the previous server.
- Agent sessions on the previous server and on the next one can share a browser.
- A running session on the previous server can update itself to the next one.

The previous release is the newest one with a lower version than the side being tested. If the other side has already made later releases, those are tested too. For example, when the npm package 0.8.0 is out and the extension on `main` is still 0.8.0, the extension is tested with the servers 0.8.0 and 0.7.0.

To promise more, raise `SUPPORTED_RELEASES` in `compatibility/releases.ts`. It is 1. With 2, the release before the previous one is tested as well.

## The checks

| Presubmit job | Command | What it does |
| --- | --- | --- |
| Compatibility / With the released extension | `npm run test:compatibility -- extension` | Runs the end-to-end tests with the released extension and this checkout's server |
| Compatibility / With the released server | `npm run test:compatibility -- server` | Runs them with the released server and this checkout's extension |
| Compatibility / API definitions | `npm run test:compatibility:api` | Compares the [extension API](protocol.md) with the one in each release |

The jobs are part of `.github/workflows/presubmit.yml`. Both publish workflows have the same jobs, and share their steps through `.github/actions/compatibility`. The rules of `main` require the three by name, so update the rules when you rename one.

`npm run test:compatibility` runs both end-to-end directions. Add a test file's path to run only that file. The commands need the [GitHub CLI](https://cli.github.com), signed in, to list the releases.

The released extension is the zip attached to the GitHub release, which is what the Chrome Web Store gets. The only change is the port: the harness replaces 17373 in `background.js` with the test's own port. The released server is the npm package. It runs without its launcher, so it does not update itself during a test.

### End-to-end tests

These are the same tests as `npm run test:e2e`, so a new test also covers compatibility. Chromium and the simulated Safari always run. Firefox runs once the released version is 0.8.0 or later, the first with Firefox support. The theme and localisation tests are left out, because they only look at the extension's own pages.

Three files in `e2e/compatibility/` run only here:

| File | What it covers |
| --- | --- |
| `servers.test.ts` | Sessions on the released server and on this one sharing a browser: this one takes the bridge over, the released one works through it and takes over again when it ends, and a released server joins a running newer one. |
| `launcher.test.ts` | A released launcher finding a newer version and switching to this server in the middle of a session. A local stand-in for the npm registry and `npx` offers this checkout's build. It takes over a minute, because the launcher first checks after one. |
| `extensionUpdate.test.ts` | Updating the released extension to this one in the same browser profile, which keeps the profile's id and name. |

### API definitions

`compatibility/apiChanges.ts` compares the `.proto` files with those in each release. It fails when:

- a service, method, field or enum value that the release had is gone or has another number, unless the release already marked it `deprecated`,
- a field changed its type, or changed between `optional` and required,
- a message that the release knows has a new field that is not `optional`, which the release would never send.

New names for messages, fields and enum values are fine, because they are sent as numbers. The check finds the files through the extension's release tag and the commit npm recorded for the server. Version 0.7.0 has no `.proto` files, so the check has nothing to compare until 0.8.0 is released.

## When a check fails

Either keep the old behaviour next to the new one for a release, as [protocol.md](protocol.md#compatibility) describes, or, if the test covers something the released version never had, say so in the test:

```ts
it.skipIf(extensionIsBefore('0.8.0'))('opens the activity log', ...);
```

`extensionIsBefore` and `serverIsBefore` in `e2e/support/harness.ts` are false in the normal end-to-end run. Use them only for something that is new in that version, or whose text or look changed in it. Never use them to get past a feature that worked in the release. Prefer a condition on one expectation to skipping the whole test, and remove conditions for versions that are no longer tested.

## What the checks cannot see

- **Releases older than the promise.** They may work, but nothing tests them.
- **What is live in the stores.** A release can wait for review for days while later ones are tagged. Check the live versions before publishing, as [npm-publishing.md](npm-publishing.md#release-order) says.
- **Real Safari**, as [testing.md](testing.md#safari) explains.
- **A released tool that no test calls.** The tests check that the released server offers no tool this checkout lacks, but not every parameter.
