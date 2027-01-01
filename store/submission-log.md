# Store submission log

What each store received, when, and what we learned from it. Add an entry for every submission and every reviewer question, newest version first. The copy itself is in [chrome](chrome/submission.md), [firefox](firefox/submission.md) and [safari](safari/submission.md).

## 0.8.0, 1 January 2027

Built from tag `v0.8.0`, commit e58cdaa. Times are UTC.

| Store | Submitted | State after submitting | Link |
| --- | --- | --- | --- |
| Mac App Store | 14:46 | Waiting for Review. Releases by itself once approved | [App Store Connect](https://appstoreconnect.apple.com/apps/6855116526/distribution/macos/version/inflight), Apple ID 6855116526 |
| Chrome Web Store | 14:55 | Pending review | [Dashboard](https://chrome.google.com/webstore/devconsole/10394421-983d-4910-9716-1828882027b8/kmhcfgambmbglmgdjmdlkhcfkfpkddgb/edit/status) |
| Firefox Add-ons | 15:32 | Awaiting Review | [Version page](https://addons.mozilla.org/en-US/developers/addon/anybrowser/versions/6965761) |

### All stores

- First release under anyuse.dev. New listings in Safari (`dev.anyuse.anybrowser`) and Firefox (`anybrowser@anyuse.dev`), an update in Chrome.
- The images show one workflow each, on solid colours. An earlier set on a purple gradient was dropped before submitting.
- PostHog keeps only the country and continent of a usage event. The privacy policy, the App Store privacy answers (Coarse Location) and the Chrome disclosures (Location) say the same.

### Mac App Store

- Apple does not allow changing a bundle ID, so this is a new app record. The old one, 6837496354, was never live. Its pending submission from 22 November 2026 was cancelled.
- Apple asked once, on the old record (guideline 2.1, 10 December 2026), why users have to run an `npx` command. The review notes no longer mention the command. An answer to send if they ask again is in the [submission copy](safari/submission.md).
- Available in 10 countries and regions where people speak English or Chinese, without mainland China, to roll out gradually. More can be added without a new review.
- The promotional text sells a benefit, getting tabs under control, and the description explains. It can be changed at any time without a review.
- The content rights answer is saved only after **Done** in the dialog and then **Save** on the App Information page. Until then, **Add for Review** refuses.
- Three screenshots, no app preview videos. The screenshots are in the order agents, duplicates, trip, the reverse of their file numbers.

### Chrome Web Store

- Updated: package, English description, three screenshots, two promo tiles, homepage and support links, the `storage` justification, data disclosures and test instructions. The translated descriptions in `chrome/descriptions/` were not part of this submission.
- No promo video. It needs a YouTube link.
- Chrome blocks extensions on the dashboard, so an agent cannot fill it in. Upload and paste by hand.

### Firefox Add-ons

- Mozilla's check found no errors and 10 warnings. It names "Unsafe assignment to innerHTML" as one that can lead to rejection. The reviewer notes explain all of them.
- The package description, taken from the Chrome one, says agents can operate web pages. They cannot in Firefox, so the summary was corrected on the listing in all 29 languages it had, and the reviewer notes say so.
- The listing does not take the icon from the package straight away. Upload it with the screenshots, on the Edit Product Page.
- Selecting the three screenshots at once added them in reverse order, so check the order before saving.
