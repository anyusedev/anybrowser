# GitHub releases

The Publish Release workflow (`.github/workflows/publish.yml`) builds the files on each [GitHub release](https://github.com/anyusedev/anybrowser/releases): the Chrome ZIP, the Firefox ZIP and the [Claude Desktop extension](claude-desktop-extension.md). Run it by hand from `main`; on any other branch it does nothing.

## Verifying a download

From 0.9.0 on, GitHub keeps a signed record (an [artifact attestation](https://docs.github.com/en/actions/concepts/security/artifact-attestations)) of the commit and workflow that built each file. To check a file, install the [GitHub CLI](https://cli.github.com), sign in with `gh auth login`, and run:

```bash
gh attestation verify agent-browser-bridge.mcpb \
  --repo anyusedev/anybrowser \
  --signer-workflow anyusedev/anybrowser/.github/workflows/publish.yml
```

The command fails if the file was changed after the workflow built it, or was built anywhere else. It works the same for the ZIPs. Releases up to 0.8.0 have no record, so it fails for their files too.

The record says where a file came from. It is not an Apple, Windows or `.mcpb` signature, so it does not change what an operating system or Claude Desktop shows when someone opens the file.

Once [releases are locked](#locking-releases), GitHub also signs the list of files on each release. This checks a file against that list:

```bash
gh release verify-asset v0.9.0 agent-browser-bridge.mcpb --repo anyusedev/anybrowser
```

## What the workflow does before publishing

A locked release cannot be repaired, so everything that can go wrong has to stop the workflow before the release is public:

1. It compares the server's and the extension's versions, then runs the [compatibility checks](compatibility.md), the type check and the unit tests.
2. It builds the three files and reads the version inside each one. All must match the release.
3. It records the commit and workflow for each file, and verifies each file with the command above.
4. It uploads the files to a draft release, and publishes the draft once all of them are there. The tag goes on the commit that was built, even if `main` has moved on since.

If a step fails, nothing is published. Fix the cause and run the workflow again with the same version.

GitHub can refuse the last step if `main` moved on during the run and the built commit itself changed a file in `.github/workflows`. Run the workflow again on the new `main`.

## Locking releases

GitHub calls this [immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases). An administrator turns it on under **Settings > General > Releases > Enable release immutability**. It applies only to releases published after that, so 0.8.0 and earlier stay as they are.

On a locked release:

- files cannot be added, replaced or removed, and the tag cannot move,
- the title and the notes can still be edited,
- deleting the release does not free its version, because GitHub never accepts the same tag again.

So a bad file needs a new version, for the extension and the server together:

1. Raise both versions on `main` to the next patch release, as [Version numbers](npm-publishing.md#version-numbers) describes, and merge the fix.
2. Run Publish npm package and Publish Release.
3. Say in the bad release's notes which version replaces it.

The new release becomes the latest one, so `releases/latest` links, such as the one for the Claude Desktop extension, give the fixed file.
