import type { BrowserContext } from 'playwright';
import { chartArt, gardenArt, hotelArt, lisbonArt, pastaArt, reportArt, trayArt } from './art.ts';
import { escapeHtml } from './html.ts';
import { textDirection, topics, type Locale, type Topic } from './locale.ts';

export interface DemoSite {
  pages: Map<string, string>;
  tabUrl(topic: Topic, index: number): string;
}

const ARTWORK: Record<Topic, Array<() => string>> = { travel: [lisbonArt, hotelArt, lisbonArt], work: [chartArt, reportArt, reportArt], recipes: [pastaArt, trayArt] };
const ADDRESSES: Record<Topic, string[]> = {
  travel: ['flights.example.com/lisbon', 'stays.example.com/alfama', 'guides.example.com/lisbon'],
  work: ['dashboard.example.com/q3', 'docs.example.com/q3-report', 'docs.example.com/meeting-notes'],
  recipes: ['recipes.example.com/weeknight-pasta', 'recipes.example.com/tray-bake'],
};
export const RELEASE_URL = 'https://console.example.com/pocket-garden';
export const RELEASE_TITLE = 'Pocket Garden 2.0';
const PUBLISHER = 'Ada Lovelace';
const DISPLAY_FONT = "'Iowan Old Style', Charter, Caladea, Georgia, serif";

const tabUrl = (topic: Topic, index: number) => `https://${ADDRESSES[topic][index]!}`;

export const shownAddress = (url: string) => url.replace(/^https:\/\//, '').replace(/\/$/, '');

function articlePage(locale: Locale, topic: Topic, index: number, title: string) {
  return `<!doctype html>
<html lang="${locale.languageTag}" dir="${textDirection(locale.languageTag)}">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(title)}</title>
    <style>
      body { margin: 0; font: 16px/1.6 system-ui, sans-serif; color: #211d2e; background: #fffdf9; }
      .art svg { display: block; width: 100%; height: 300px; }
      @media (max-width: 400px) { .art svg { height: 244px; } }
      main { padding: 24px 30px; }
      h1 { margin: 0 0 18px; font: 700 30px/1.2 ${DISPLAY_FONT}; text-wrap: balance; }
      .line { height: 11px; border-radius: 6px; background: #e9e4da; margin: 13px 0; }
    </style>
  </head>
  <body>
    <div class="art">${ARTWORK[topic][index]!()}</div>
    <main>
      <h1>${escapeHtml(title)}</h1>
      <div class="line"></div><div class="line" style="width: 86%"></div><div class="line" style="width: 94%"></div><div class="line" style="width: 58%"></div>
    </main>
  </body>
</html>`;
}

function releasePage(locale: Locale) {
  const text = locale.strings.release;
  return `<!doctype html>
<html lang="${locale.languageTag}" dir="${textDirection(locale.languageTag)}">
  <head>
    <meta charset="utf-8" />
    <title>${RELEASE_TITLE}</title>
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; font: 16px/1.45 system-ui, sans-serif; color: #14352a; background: #f6fbf7; }
      .art svg { display: block; width: 100%; height: 196px; }
      main { padding: 14px 26px; }
      header { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 12px; }
      h1 { margin: 0; font: 700 27px/1.2 ${DISPLAY_FONT}; white-space: nowrap; }
      header i { flex: none; width: 34px; height: 34px; border-radius: 50%; background: #ffc21a; font: 700 16px/34px system-ui, sans-serif; text-align: center; }
      form { display: flex; flex-direction: column; gap: 12px; }
      label { font-size: 15px; font-weight: 600; color: #3f5f52; }
      .notes input { display: block; margin-top: 5px; font: 500 17px/1.4 system-ui, sans-serif; padding: 10px 12px; border: 1.5px solid #b9d3c4; border-radius: 9px; color: #14352a; width: 100%; background: #fff; }
      .notes input:focus { outline: 3px solid #9fdcb9; border-color: #17794b; }
      .privacy { display: flex; align-items: center; gap: 10px; }
      .privacy input { flex: none; width: 21px; height: 21px; margin: 0; accent-color: #17794b; }
      button { font: 650 17px/1.4 system-ui, sans-serif; padding: 11px; border: 0; border-radius: 10px; background: #17794b; color: #fff; }
      #live { margin-top: 14px; padding: 11px 15px; border-radius: 10px; background: #14352a; color: #fff; font-weight: 650; }
      #live[hidden] { display: none; }
    </style>
  </head>
  <body>
    <div class="art">${gardenArt()}</div>
    <main>
      <header><h1>${RELEASE_TITLE}</h1><i title="${PUBLISHER}">${PUBLISHER[0]!}</i></header>
      <form id="release">
        <label class="notes">${escapeHtml(text.whatsNew)}<input id="notes" autocomplete="off" /></label>
        <label class="privacy"><input id="privacy" type="checkbox" />${escapeHtml(text.privacy)}</label>
        <button type="submit">${escapeHtml(text.publish)}</button>
      </form>
      <div id="live" role="status" hidden>${escapeHtml(text.live)}</div>
    </main>
    <script>
      document.getElementById('release').addEventListener('submit', (event) => {
        event.preventDefault();
        document.getElementById('live').hidden = false;
        document.activeElement.blur();
      });
    </script>
  </body>
</html>`;
}

export async function serveDemo(context: BrowserContext, locale: Locale): Promise<DemoSite> {
  const pages = new Map<string, string>([[RELEASE_URL, releasePage(locale)]]);
  for (const topic of topics) {
    locale.strings.tabs.pages[topic].forEach((title, index) => pages.set(tabUrl(topic, index), articlePage(locale, topic, index, title)));
  }
  await context.route(/^https:/, (route) => {
    const body = pages.get(route.request().url());
    return body ? route.fulfill({ contentType: 'text/html; charset=utf-8', body }) : route.fulfill({ status: 404, body: '' });
  });
  return { pages, tabUrl };
}
