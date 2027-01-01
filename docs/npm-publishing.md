# npm publishing

The Publish npm package workflow publishes `agent-browser-bridge-mcp` from `main` using GitHub Actions OIDC. It does not need `NPM_TOKEN` or `NODE_AUTH_TOKEN`. The workflow grants `id-token: write` and runs on a GitHub-hosted runner with Node 26, which includes a compatible npm CLI.

## The package page

npm shows `packages/server/README.md` on the package page, and searches the `description` and `keywords` in `packages/server/package.json`. The README repeats the install steps and example prompts from the main README, so update it when those change. Its screenshot is loaded from the website, because npm cannot show an image that is not in the package.

## Release order

Release the extension to the stores first and publish the npm package last, once the new extension version is live in every store it is published in: the Chrome Web Store and, once the Safari app is released, the Mac App Store, and addons.mozilla.org once the Firefox extension is listed there. Approved or pending review is not enough. The first Firefox release is the one exception, because servers from before Firefox support refuse its connection; see [firefox.md](firefox.md#release-order).

A published server version reaches every running agent within an hour: the launcher checks npm's `latest` tag every hour and switches to it (see [updates.md](updates.md)), and every install command uses `npx -y agent-browser-bridge-mcp@latest`. The extension takes days to get through store review. A server published first would talk to the old extension for that whole time.

Publish npm package publishes whatever is on `main` when it runs, which by then may include server changes merged after the extension release. Check that everything it publishes works with the extension version that is live in the stores.

Some users stay on an older extension for a while, because Chrome rolls updates out gradually and disables an extension whose update adds permission warnings until the user accepts them. Keep each change compatible in both directions with the previous release, and remove the old behaviour one release later:

- The new server still works with the previous extension.
- The new extension still works with the previous server, which agents keep running until the launcher's next check.

Do not bump `PROTOCOL_VERSION` for this. The server closes the connection of any extension whose protocol version differs from its own, so a bump disconnects every user still on the previous extension.

The extension API has versions of its own, in its Protocol Buffers packages. [protocol.md](protocol.md) describes how to change it without breaking the previous release.

## Version numbers

On `main`, `packages/extension/package.json` and `packages/server/package.json` hold the next version to release, not the last one released. Marks in the [extension API](protocol.md#marking-when-something-changed) use the extension's version.

The extension and the npm package are released days apart, so each version is raised separately, together with its entry in `package-lock.json`:

1. Run Publish Release, which tags the commit, such as `v0.8.0`. Then raise the extension's version on `main` to the following release. Build that release for every store from the tag.
2. Once the extension is live in every store, run Publish npm package. Then raise the server's version on `main`.

Do not raise the server's version before the npm package is published. Publish npm package always publishes `main`, so it would skip a version.

Presubmit's Version is unreleased check compares the extension's version with the latest GitHub release. After a release it fails on `main` and on every pull request until the pull request that raises the version is merged. Pull requests that already failed need a new push to run it against the new `main`. It does not check the server's version.

The publish workflows only refuse a version that is already published. An unreleased version is always on `main`, so running one by mistake publishes it.

## Trusted publisher settings

Configure the package's Trusted publishing section on npm with:

| Field | Value |
| --- | --- |
| Provider | GitHub Actions |
| Organization or user | lx223 |
| Repository | agent-bridge-browser-extension |
| Workflow filename | publish-npm.yml |
| Environment name | Leave empty |
| Allowed action | npm publish |

The workflow uses direct publishing. A stage-only publisher requires changing the command to `npm stage publish` and approving the resulting version on npm.

After verifying a successful OIDC release, remove the repository's `NPM_TOKEN` Actions secret, revoke the corresponding npm token, and select Require two-factor authentication and disallow tokens in the package's publishing access settings. Verify the token is not needed by other packages before revoking it.

New trusted publisher configurations must complete a first successful publish within two days or they expire. A version already published to npm cannot be republished; increment `packages/server/package.json` and its lockfile entry after each release, as described in [Version numbers](#version-numbers).

See [npm's trusted publishing documentation](https://docs.npmjs.com/trusted-publishers/) for setup requirements and troubleshooting.
