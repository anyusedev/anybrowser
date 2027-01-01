# Store assets

The images and videos for the Chrome Web Store, Mac App Store and Firefox Add-ons listings are drawn by a script, `npm run store:assets`. The English files are committed in [`store/listing/`](../store/listing), ready to upload. Files in other languages are rendered when they are needed and not committed.

Each image shows one workflow from request to result, and each store shows three:

| Store | 1 | 2 | 3 |
| --- | --- | --- | --- |
| Chrome | An agent publishes an app release on a signed-in site while the user reads another page, then brings the tab forward for one yes | An agent groups a pile of tabs by topic | Three agents work at once, each in its own window |
| Safari | An agent opens the pages for a trip and closes the old search tabs | An agent finds duplicate tabs, asks in the page, then closes them | Three agents work at once |
| Firefox | An agent groups a pile of tabs by topic | An agent finds an earlier page in the history and opens it again | Three agents work at once |

Firefox has no page tools and Safari has neither page tools nor tab groups, so their workflows differ from Chrome's. Do not reuse one store's files for another.

## Files

| File in `store/listing/` | Where it goes | Store limits |
| --- | --- | --- |
| `chrome/en/1-release.png`, `2-tabs.png`, `3-agents.png` | Screenshots, 1280x800 | Up to 5 per language |
| `chrome/en/promo-video.mp4` | Upload to YouTube, then paste the link in Promo video | One per language |
| `chrome/en/promo-video-thumbnail.png` | The YouTube video's thumbnail, 1280x720 | |
| `chrome/promo/small-promo-tile-440x280.png` | Small promo tile | One for all languages |
| `chrome/promo/marquee-promo-tile-1400x560.png` | Marquee promo tile | One for all languages |
| `chrome/promo/store-icon-128.png` | Store icon, with the 16 pixel transparent border the store asks for | |
| `safari/1-trip.png`, `2-duplicates.png`, `3-agents.png` | Screenshots of the macOS version, 2560x1600 | Up to 10 per language |
| `safari/app-preview-1-trip.mp4`, `app-preview-2-duplicates.mp4`, `app-preview-3-agents.mp4` | App Previews of the macOS version | Up to 3 per language, 15 to 30 seconds each |
| `firefox/1-tabs.png`, `2-history.png`, `3-agents.png` | Screenshots, 1280x800 | One set for all languages |
| `firefox/promo-video.mp4`, `promo-video-thumbnail.png` | addons.mozilla.org has no field for a video. Upload it to YouTube and link it from the description | |

The number at the start of a file name is its position in the listing. In the Chrome dashboard, set each language's screenshots and video under Localized screenshots and Localized promo video. The promo tiles cannot be localised, so they carry no text but the product name.

## Rendering

```bash
npm run store:assets
npm run store:assets -- --locale en --out store/listing
npm run store:assets -- --store chrome --locale de,ja
npm run store:assets -- --store chrome --locale en --kind screenshots --scene tabs,release
npm run store:assets -- --store safari --kind video
```

| Option | Values | Default |
| --- | --- | --- |
| `--store` | `chrome`, `safari`, `firefox` | all three |
| `--kind` | `screenshots`, `video`, `promo` (Chrome only) | all three |
| `--locale` | Chrome locale codes from `store/assets/locales/` | every locale |
| `--scene` | Chrome scenes: `release`, `tabs`, `agents` | every scene |
| `--out` | any folder | `store/assets/out`, which is not committed |

The second command updates the committed files. Run it after changing a design or an English text.

The script builds the extension and the MCP server, then needs Playwright's Chromium and, for the Firefox files, Playwright's Firefox (`npx playwright install chromium firefox`). Videos also need `ffmpeg` with `libx264` on the `PATH`. The languages use many scripts, from Arabic and Devanagari to Thai and Ethiopic. macOS and Windows have fonts for them; on Linux install `fonts-noto-core` and `fonts-noto-cjk`, or the text renders as empty boxes. The English files take about two minutes. Every Chrome language takes much longer, most of it one video per language, so pick languages with `--locale` or skip the videos with `--kind screenshots`.

## What is real and what is drawn

The script uses the end-to-end harness in `e2e/support/`. Each workflow is a real session: agents call the built MCP server, and the built extension carries the calls out in a browser. The tab lists, groups, form contents and the agent's question are what the extension produced, captured at that point in the session. Chrome shows the question in a window of its own, so the script captures that window and places it over the page, with a plain title bar. Safari's popover has the same layout, so the Safari pictures use the same capture without the title bar. The three agents are three connected sessions.

The demo pages are made up and served under `example.com` addresses, so they belong to no real site. The caption, the chat, the window frame with its sidebar of tabs, and the two labelled pointers are drawn around the captures. The chat leaves out calls that only read a page.

- **Firefox** files come from a real Firefox with the Firefox package.
- **Safari** files come from Chromium, with the tool calls renamed to their `safari_` names, because the script cannot drive Safari. They use only tools that Safari has. App Review can ask for captures of the app itself; record those on a Mac if it does.

## Design

Each workflow has its own flat background colour from `TONES` in `store/assets/frame.ts`, with the product's mark behind it. None is purple, and there are no gradients, at the owner's request. The orange pointer is the agent and the black one is the user.

## Videos

Each video is 1920x1080, H.264 at 30 frames per second, with a silent stereo AAC track, which suits both YouTube and App Store app previews. The script renders the frames itself instead of recording the screen: it lays out every slide in one page, drives the animations with the Web Animations API, sets the clock for each frame and pipes the screenshots into `ffmpeg`. It never drops a frame, and it captures a frame that does not change only once.

Chat messages appear one at a time, and the window changes when the tool call that changed it appears. Tabs slide to their new places. The timings are at the top of `store/assets/video.ts`. The script fails if an app preview would fall outside the App Store's 15 to 30 seconds.

## Languages

The store shows each person the listing in their own language, so every language the listing has needs its own screenshots and video, or people see the English ones. `store/assets/locales/` has one file for each language that has a store description in `store/chrome/descriptions/`, plus English, which is every language the Chrome Web Store supports. `npm test` fails if a listing language has a description but no screenshot strings.

Each file holds the captions, the chat transcript, the demo page text and the video's tagline and closing line. `en.json` is the reference.

Arabic, Persian and Hebrew are laid out from right to left: the caption, chat, window and demo pages mirror, as the extension's own pages do. The tool calls in the chat stay left to right, because they are code. Chinese, Japanese and Korean text uses that language's own fonts first, in `fontStack` in `store/assets/frame.ts`, so shared characters take the regional glyph shapes.

When the store gains a language, add its description, then copy `en.json` to a file named with the same [Chrome Web Store locale code](https://developer.chrome.com/docs/extensions/reference/api/i18n#locales) and translate every value. Keep placeholders such as `{tabs}` and keep the same number of entries in each list. The script and `npm test` both reject a file whose name is not a Chrome Web Store locale code, and a locale file with missing, extra or empty strings or with different placeholders. If a caption, transcript or title card is too long for its box, the script still writes the file but lists the text that was cut off and exits with an error, so shorten that text and run it again.

The translations other than English were written without a native speaker review. Have them checked before you publish them.

## Layout

| File in `store/assets/` | Holds |
| --- | --- |
| `generate.ts` | The command line, and which files are written where |
| `scenes.ts` | The Chrome release workflow and the list of Chrome scenes |
| `session.ts` | Starting the browsers and agents, and the workflows several stores share |
| `safari.ts`, `firefox.ts` | The workflows and captions of those stores |
| `demo.ts`, `art.ts` | The demo pages and their illustrations |
| `frame.ts` | The caption, chat and window templates, colours, and the screenshot and video layouts |
| `render.ts` | Turning a page into an image, and checking that the text fits |
| `video.ts` | The video timeline, animation and encoding |
| `tiles.ts` | The promo tiles and store icon |

To add a Chrome scene, add its name to `sceneNames` in `locale.ts`, a caption for it in every locale file, a background in `SCENE_TONES` and a capture function in `scenes.ts`. It then appears in the screenshots and the video.
