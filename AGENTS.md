# Repository instructions

These instructions apply to the entire repository.

## No code comments

- Do not add code comments, including inline comments, block comments, documentation comments, or commented-out code.
- Use clear names and straightforward code to communicate intent.
- Put necessary explanations in Markdown documentation instead of source code comments.

## Releasing the extension

Publish and submit only when the maintainer asks for the release. Work in this order:

1. **Publish from `main`.** Run Publish Release, then raise the extension's version on `main` straight away, because every pull request fails until that is merged. See [Version numbers](docs/npm-publishing.md#version-numbers). The npm package is [released separately](docs/npm-publishing.md#release-order).
2. **Build every store's package from the release tag**, never from `main`. Chrome and Firefox use the ZIPs attached to the GitHub release; Safari is built on a Mac from the tag.
3. **Check the privacy answers against the code.** Compare what the extension collects, stores and sends, including what PostHog adds, with [PRIVACY.md](PRIVACY.md) and each store's answers. Merge changes to the policy before submitting, because the stores link to it on `main`.
4. **Overwrite `submission.md` for each store** with the answers for this release: [Chrome](store/chrome/submission.md), [Firefox](store/firefox/submission.md), [Safari](store/safari/submission.md). Each holds only the current listing text, category, links, countries, privacy answers, permission reasons and reviewer notes. Leave out dates, past versions, submission history, reviewer conversations and contact details. Do not add a submission log.
5. **Submit**, following [Chrome](docs/chrome-web-store.md#release-steps), [Firefox](docs/firefox.md#before-publishing) and [Safari](docs/safari-app-store.md#release-steps). Check every listing field, including the homepage and support links, not only the package.
6. **Make the files match.** If an answer changes while submitting, change `submission.md` too. Confirm each store shows the version as in review before reporting it as submitted.

### What needs the maintainer

- **Chrome's dashboard:** extensions cannot read or change it. Prepare the files and texts, and the maintainer uploads and pastes them.
- **Files:** the maintainer picks packages, source archives and images in the browser's file dialog.
- **Sign-ins and agreements.**
- **The final submit**, unless they have told you to do it.

Bring the tab and its window to the front when you need them, and ask for one thing at a time.

### Easy to miss

- Say only what works in that browser. Firefox and Safari have no page tools, and Safari has no tab groups.
- App Store Connect saves the content rights answer only after **Done** in the dialog and **Save** on the App Information page.
- Images picked together can be added in reverse order. Check the order before saving.
- Mozilla asks for the source archive, and its listing needs the icon uploaded by hand.
