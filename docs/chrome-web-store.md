# Chrome Web Store releases

Copy-ready dashboard fields and reviewer instructions live in [store/chrome/submission.md](../store/chrome/submission.md). Record each submission and reviewer question in the [submission log](../store/submission-log.md).

The store listing is managed in the [developer dashboard](https://chrome.google.com/webstore/devconsole/10394421-983d-4910-9716-1828882027b8/kmhcfgambmbglmgdjmdlkhcfkfpkddgb/edit).

## Store assets

The English screenshots, promo tiles and promo video are in [`store/listing/chrome/`](../store/listing/chrome). [Store assets](store-assets.md) says which file goes in which dashboard field and how to render them again, including in the other listing languages.

## Languages and regions

The package ships translations for every language the store supports (see [Localisation](localisation.md)). The store reads the extension's name and summary from the package for each language. The detailed description and screenshots are per language in the dashboard under Store listing; a language without its own description shows the English one.

The detailed description for each language other than English is in [`store/chrome/descriptions/`](../store/chrome/descriptions), one file per locale code, such as `de.md` or `pt_BR.md`. Paste each file into that language's Store listing. The English text is in the [submission copy](../store/chrome/submission.md). The translations had no native speaker review; they use the same terms as the extension's `messages.json` for each language, so the open questions in [Localisation](localisation.md#review) apply to them too. When the English description changes, update every file.

Which countries can install the extension is a separate setting under Distribution > Regions, and does not depend on the languages. Keep it on all regions.

## Release steps

1. Run the repository checks and the Publish Release workflow on the intended main commit. Once it finishes, raise the extension's version on `main`; see [Version numbers](npm-publishing.md#version-numbers).
2. Download the extension ZIP from that GitHub release and verify its manifest version.
3. Upload the ZIP under Package in the developer dashboard.
4. Review the description, permission justifications and data disclosures in the [submission copy](../store/chrome/submission.md) against the new package and privacy policy. If the release changes what the extension looks like or does, render the [store assets](store-assets.md) again, commit the English ones and upload them. Save the draft.
   The permissions added after 0.4.1 add install warnings: `history` and `sessions` ("Read and change your browsing history on all your signed-in devices"), `readingList`, `bookmarks`, `downloads`, `topSites` and `notifications`. `search` and `sidePanel` add none. When an update adds warnings like these, Chrome disables the extension for existing users until they accept it, so the bridge stays disconnected for them until then. Mention this in the release notes.
5. Submit for review. The 0.3.0 submission kept the existing tester distribution and enabled automatic publication after approval.
6. Verify that the dashboard reports Pending review. Submission does not mean the update is already published.

The MCP server is released separately through the Publish npm package workflow and any approval required on npm's staged packages page. It does not have to wait for the store review. See [npm publishing](npm-publishing.md#release-order) for what to check first and its trusted publisher configuration.
