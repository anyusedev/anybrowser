import type { BrowserContext } from 'playwright';
import { AZULEJO_TILES, chartArt, hotelArt, lisbonArt, pastaArt, reportArt, trayArt } from './art.ts';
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
export const BOOKING_URL = 'https://casaazul.example.com/';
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

function bookingPage(locale: Locale) {
  const text = locale.strings.booking;
  return `<!doctype html>
<html lang="${locale.languageTag}" dir="${textDirection(locale.languageTag)}">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(text.restaurant)}</title>
    <style>
      * { box-sizing: border-box; }
      body { margin: 0; font: 17px/1.45 system-ui, sans-serif; color: #1b2436; background: #eef4fb; }
      .hero { height: 150px; background: ${AZULEJO_TILES}; }
      .hero div { display: inline-block; padding: 12px 34px 14px; background: #1d4fb8; color: #fff; }
      .hero h1 { margin: 0; font: 700 38px/1.1 ${DISPLAY_FONT}; }
      .hero p { display: flex; align-items: center; gap: 8px; margin: 7px 0 0; font: 600 15px/22px system-ui, sans-serif; }
      .hero i { width: 22px; height: 22px; border-radius: 50%; background: #ffc21a; color: #1b2436; font: 700 12px/22px system-ui, sans-serif; text-align: center; }
      .card { position: relative; margin: -48px 34px 0; background: #fff; border-radius: 16px; padding: 24px 28px 26px; box-shadow: 0 12px 30px rgba(20, 50, 110, 0.18); }
      h2 { margin: 0 0 14px; font-size: 23px; line-height: 1.25; }
      form { display: grid; grid-template-columns: 1fr 140px; gap: 14px 16px; }
      label { display: flex; flex-direction: column; gap: 5px; font-size: 15px; font-weight: 600; color: #4a5670; }
      input { font: inherit; font-weight: 500; font-size: 19px; padding: 9px 13px; border: 1.5px solid #c3cee0; border-radius: 9px; color: #1b2436; width: 100%; }
      input:focus { outline: 3px solid #9dbcf5; border-color: #1d4fb8; }
      .when { grid-column: 1 / -1; font-size: 17px; }
      button { grid-column: 1 / -1; font: inherit; font-size: 18px; font-weight: 650; padding: 12px; border: 0; border-radius: 10px; background: #1d4fb8; color: #fff; }
      #confirmation { margin-top: 14px; padding: 11px 16px; border-radius: 10px; background: #d6f5e0; color: #0d5a30; font-weight: 650; }
      #confirmation[hidden] { display: none; }
    </style>
  </head>
  <body>
    <div class="hero">
      <div>
        <h1>${escapeHtml(text.restaurant)}</h1>
        <p><i>${escapeHtml([...text.guestName][0]!)}</i>${escapeHtml(text.guestName)}</p>
      </div>
    </div>
    <div class="card">
      <h2>${escapeHtml(text.heading)}</h2>
      <form id="booking">
        <label>${escapeHtml(text.name)}<input id="name" name="name" autocomplete="off" /></label>
        <label>${escapeHtml(text.guests)}<input id="guests" name="guests" type="number" min="1" max="12" /></label>
        <div class="when"><strong>${escapeHtml(text.when)}:</strong> ${escapeHtml(text.tonight)}</div>
        <button type="submit">${escapeHtml(text.submit)}</button>
      </form>
      <div id="confirmation" role="status" hidden></div>
    </div>
    <script>
      const template = ${JSON.stringify(text.confirmation)};
      document.getElementById('booking').addEventListener('submit', (event) => {
        event.preventDefault();
        const values = { name: document.getElementById('name').value, guests: document.getElementById('guests').value };
        const confirmation = document.getElementById('confirmation');
        confirmation.textContent = template.replace(/\\{(\\w+)\\}/g, (match, key) => values[key] ?? match);
        confirmation.hidden = false;
        document.activeElement.blur();
      });
    </script>
  </body>
</html>`;
}

export async function serveDemo(context: BrowserContext, locale: Locale): Promise<DemoSite> {
  const pages = new Map<string, string>([[BOOKING_URL, bookingPage(locale)]]);
  for (const topic of topics) {
    locale.strings.tabs.pages[topic].forEach((title, index) => pages.set(tabUrl(topic, index), articlePage(locale, topic, index, title)));
  }
  await context.route(/^https:/, (route) => {
    const body = pages.get(route.request().url());
    return body ? route.fulfill({ contentType: 'text/html; charset=utf-8', body }) : route.fulfill({ status: 404, body: '' });
  });
  return { pages, tabUrl };
}
