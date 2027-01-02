# npm publishing

The Publish npm package workflow publishes the MCP server from `main` using GitHub Actions OIDC, as `@anyusedev/anybrowser` and under its former name, `agent-browser-bridge-mcp`. Both packages have the same version and code. It also publishes the [Go program](go-server.md#starting-from-npm) for each system. Agents set up before the rename still start the former name, and launchers up to 0.7.0 check it for updates, so do not stop publishing it. If a package fails to publish, run the workflow again: it skips the names that already have the version. It does not need `NPM_TOKEN` or `NODE_AUTH_TOKEN`. The workflow grants `id-token: write` and runs on a GitHub-hosted runner with Node 26, which includes a compatible npm CLI.

## Packages

| Package | Holds |
| --- | --- |
| `@anyusedev/anybrowser-<system>-<processor>` | The Go program for `darwin`, `linux` or `win32` on `arm64` or `x64` |
| `@anyusedev/anybrowser` | The Node.js server and the entry point that can start the Go program |
| `agent-browser-bridge-mcp` | The same under the former name |

`packages/server/npm/release.ts` lists what is missing on npm, and with `publish` also builds and publishes it. The programs go first, because running servers look for the program of a new version as soon as the main package has it.

npm accepts a trusted publisher only for a package that already exists. The workflow therefore leaves out programs whose names are not on npm yet, and warns about them. The main packages then do not list those programs, and agents on those systems get the Node.js server.

### Adding the program packages

This is needed once, by someone who may publish to the `@anyusedev` scope, with npm 11.10 or later and two-factor authentication. It creates each name with an empty version and lets the workflow publish to it:

```bash
npm login
for target in darwin-arm64 darwin-x64 linux-arm64 linux-x64 win32-arm64 win32-x64; do
  name="@anyusedev/anybrowser-$target"
  folder=$(mktemp -d)
  echo "{\"name\":\"$name\",\"version\":\"0.0.0\",\"license\":\"AGPL-3.0-only\"}" > "$folder/package.json"
  npm publish "$folder" --access public
  npm trust github "$name" --repo anyusedev/anybrowser --file publish-npm.yml --allow-publish --yes
  sleep 2
done
```

Choose to skip two-factor authentication for five minutes when npm offers it. Do this on the day of a release, because a trusted publisher expires after two days without a publish.

## MCP Registry listing

The Publish MCP Registry listing workflow lists each release in the [official MCP Registry](https://registry.modelcontextprotocol.io) as `io.github.anyusedev/anybrowser`. Some MCP directories copy from that registry. Others, such as Glama, need the repository added by hand. It starts by itself after Publish npm package succeeds.

`packages/server/npm/listing.ts` holds the listing, and takes the name and version from `packages/server/package.json`. The registry accepts a version only if the npm package carries the same `mcpName`, so a name change needs an npm release first. It never renames a listing or changes a published version, and it allows 100 characters for the description.

The workflow signs in with GitHub Actions OIDC and needs no secret. It is a separate file from `publish-npm.yml` because npm trusts that filename, and the registry's publishing tool should not run with permission to publish to npm. If it fails, re-run the failed run rather than starting a new one, so that it uses the commit that was released.

`glama.json` names who may manage the listing on [Glama](https://glama.ai/mcp/servers).

## Release order

The npm package and the extension can be released in any order. The npm package does not wait for a store review, because each side works with the last three releases of the other:

- The new server still works with the three previous extensions.
- The new extension still works with the three previous servers, which agents keep running until the launcher's next check.

Keep each change compatible in both directions, and remove the old behaviour three releases later at the earliest. Presubmit checks both directions against the released versions, and both publish workflows repeat the check before they publish. See [compatibility.md](compatibility.md).

This matters most for the server. A published server version reaches every running agent within an hour: the launcher checks npm's `latest` tag every hour and switches to it (see [updates.md](updates.md)), and every install command uses `npx -y @anyusedev/anybrowser@latest`. The extension takes days to get through store review, Chrome rolls updates out gradually, and it disables an extension whose update adds permission warnings until the user accepts them. So a new server always meets older extensions. Copies from an agent's plugin store are the exception: they stay on the version their plugin names until [the plugin is updated](agent-plugin.md#versions).

Publish npm package publishes whatever is on `main` when it runs. Before running it, check that everything it publishes works with the extension version that is live in the stores. A tool that only the new extension has fails on an older one with a message that asks the user to update; see [compatibility.md](compatibility.md#what-agents-are-told).

The first Firefox release is the one exception: the npm package has to come first, because servers from before Firefox support refuse its connection. See [firefox.md](firefox.md#release-order).

Do not bump `PROTOCOL_VERSION` to make a change. The server closes a JSON connection from an extension whose protocol version differs from its own, so a bump disconnects every user still on 0.7.0.

The extension API has versions of its own, in its Protocol Buffers packages. [protocol.md](protocol.md) describes how to change it without breaking a supported release.

### The direct connection to anyuse

anyuse has the test that runs its real server with the real extension. It is in anyuse's repository, which is private, so the workflows here cannot run it. Before publishing an extension that can [connect to anyuse](anyuse-connection.md), run it against the built zip, in a checkout of anyuse's default branch with Docker running:

```bash
cd golang/e2e && ANYBROWSER_EXTENSION=/absolute/path/to/anybrowser-<version>.zip go test -count=1 -run Extension ./...
```

A folder with the built extension works in place of the zip. Until both sides are finished, it only checks that the extension starts.

## Version numbers

On `main`, `packages/extension/package.json` and `packages/server/package.json` hold the next version to release, not the last one released. Marks in the [extension API](protocol.md#marking-when-something-changed) use the extension's version.

The extension and the npm package are released separately, so each version is raised separately, together with its entry in `package-lock.json`:

- **Extension:** run Publish Release, which tags the commit, such as `v0.8.0`. Then raise the extension's version on `main` to the following release. Build that release for every store from the tag.
- **npm package:** run Publish npm package. Then raise the server's version on `main`, but only once Publish Release has also run for that version.

Do not raise the server's version before the npm package is published. Publish npm package always publishes `main`, so it would skip a version.

Do not raise it before Publish Release has run either. The [Claude Desktop extension](claude-desktop-extension.md#how-it-is-released) in each GitHub release takes its version from the server, so release 0.8.0 first went out with one marked 0.9.0. Publish Release now starts by comparing the two versions, and stops if they differ. Files on a [locked release](github-releases.md#locking-releases) cannot be replaced, so the same mistake would need a new version.

A fix for the npm package alone can have a version of its own, such as 0.9.1 while the extension on `main` is at 0.10.0. Raise the server to 0.10.0 before running Publish Release.

Presubmit's Version is unreleased check compares the extension's version with the latest GitHub release. After a release it fails on `main` and on every pull request until the pull request that raises the version is merged. Pull requests that already failed need a new push to run it against the new `main`. It does not check the server's version.

Apart from that comparison, the publish workflows only refuse a version that is already published. An unreleased version is always on `main`, so running one by mistake publishes it.

## Trusted publisher settings

Configure the Trusted publishing section of both packages on npm with:

| Field | Value |
| --- | --- |
| Provider | GitHub Actions |
| Organization or user | anyusedev |
| Repository | anybrowser |
| Workflow filename | publish-npm.yml |
| Environment name | Leave empty |
| Allowed action | npm publish |

The workflow uses direct publishing. A stage-only publisher requires changing the command to `npm stage publish` and approving the resulting version on npm.

After verifying a successful OIDC release, remove the repository's `NPM_TOKEN` Actions secret, revoke the corresponding npm token, and select Require two-factor authentication and disallow tokens in the package's publishing access settings. Verify the token is not needed by other packages before revoking it.

New trusted publisher configurations must complete a first successful publish within two days or they expire. Add the publisher to the packages on the day of an npm release, not earlier. A version already published to npm cannot be republished; increment `packages/server/package.json` and its lockfile entry after each release, as described in [Version numbers](#version-numbers).

See [npm's trusted publishing documentation](https://docs.npmjs.com/trusted-publishers/) for setup requirements and troubleshooting.
