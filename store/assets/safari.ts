import { shownAddress } from './demo.ts';
import { PAGE_BESIDE_TABS, pageBody, tabsBody, type Slide, type TabRow } from './frame.ts';
import { loadLocale, REFERENCE_LOCALE } from './locale.ts';
import { capturePage, closeDuplicates, startChromium, toolMessage, workAtOnce, type Session } from './session.ts';

export const SAFARI_VIDEO = {
  tagline: 'Let your AI agent use the Safari you already use.',
  closing: 'Works with Claude Code, Cursor, VS Code and any MCP client. Everything runs on your Mac.',
};

const TRIP = {
  prompt: 'Open my Lisbon trip pages and close the old search tabs.',
  reply: 'Done. I opened 3 pages for your Lisbon trip and closed 2 old search tabs.',
  searches: [
    { id: 'search-flights', title: 'lisbon flights – Search', color: 'grey', active: true },
    { id: 'search-hotels', title: 'alfama hotels – Search', color: 'grey' },
  ],
  notes: { id: 'notes', title: 'Team meeting notes', color: 'purple' },
  pages: [
    { id: 'flights', title: 'Flights to Lisbon – compare prices', color: 'blue', active: true },
    { id: 'hotels', title: 'Hotels in Alfama', color: 'green' },
    { id: 'guide', title: 'Lisbon: top 10 things to do', color: 'orange' },
  ],
};

async function openTrip(session: Session) {
  const url = session.demo.tabUrl('travel', 0);
  const address = shownAddress(url);
  const results = '<div class="results">' + '<p><b></b><i></i><i></i></p>'.repeat(5) + '</div>';
  const page = pageBody(await capturePage(session, url, PAGE_BESIDE_TABS), PAGE_BESIDE_TABS);
  const inactive = (tab: TabRow) => ({ ...tab, active: false });
  const body = (tabs: TabRow[], content: string) => tabsBody([{ tabs }], content);
  return {
    messages: [
      { kind: 'user' as const, text: TRIP.prompt },
      toolMessage(session, 'tabs_list'),
      toolMessage(session, 'tabs_create', address),
      toolMessage(session, 'tabs_close', `${TRIP.searches.length} tabs`),
      { kind: 'agent' as const, text: TRIP.reply },
    ],
    window: {
      states: [
        { step: 0, address: 'search.example.com/?q=lisbon+flights', body: body([...TRIP.searches, TRIP.notes], results) },
        { step: 2, address, body: body([...TRIP.searches.map(inactive), TRIP.notes, ...TRIP.pages], page) },
        { step: 3, address, body: body([TRIP.notes, ...TRIP.pages], page) },
      ],
    },
  };
}

export async function safariSlides(): Promise<Array<Slide & { file: string }>> {
  const locale = loadLocale(REFERENCE_LOCALE);
  const session = await startChromium(locale, 'safari');
  try {
    return [
      {
        file: '1-trip',
        tone: 'indigo',
        caption: { headline: 'Set up a whole trip in one request', subline: 'Your AI agent opens the pages you need and clears the old tabs, in the Safari you already use.' },
        stage: await openTrip(session),
      },
      {
        file: '2-duplicates',
        tone: 'berry',
        caption: { headline: 'Clear out duplicates with one yes', subline: 'Your agent finds them, asks you right in the page, and closes them when you agree.' },
        stage: await closeDuplicates(session),
      },
      { file: '3-agents', tone: 'green', caption: locale.strings.captions.agents, stage: await workAtOnce(session) },
    ];
  } finally {
    await session.close();
  }
}
