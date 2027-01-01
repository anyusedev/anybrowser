import type { Page } from 'playwright';
import { ASK_USER_TOOL } from '../../packages/protocol/src/ask.ts';
import { refOf, type Tab } from '../../e2e/support/harness.ts';
import { RELEASE_TITLE, RELEASE_URL, shownAddress } from './demo.ts';
import { BESIDE_TABS, PAGE_BESIDE_TABS, pageBody, tabsBody, type ChatMessage, type Point, type Stage, type Tone } from './frame.ts';
import { textDirection, type Locale, type SceneName } from './locale.ts';
import { ANSWERED, call, capturePage, captureQuestion, closeDemoTabs, groupTabs, openTabs, pageAt, rowsOf, steadyScreenshot, toolMessage, workAtOnce, type Session } from './session.ts';

export type SceneCapture = (session: Session) => Promise<Stage>;

export const SCENE_TONES: Record<SceneName, Tone> = { release: 'clay', tabs: 'green', agents: 'ocean' };

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const LABEL_ROOM = 16;

const readsRightToLeft = (locale: Locale) => textDirection(locale.languageTag) === 'rtl';

const besideTabs = (locale: Locale, { x, y }: Point): Point => ({ x: Math.round(x + (readsRightToLeft(locale) ? 0 : BESIDE_TABS.x)), y: Math.round(y) });

async function pointOn(page: Page, selector: string, locale: Locale, across: number): Promise<Point> {
  const box = (await page.locator(selector).boundingBox())!;
  const fromLeft = readsRightToLeft(locale) ? 1 - across : across;
  return besideTabs(locale, { x: box.x + box.width * fromLeft, y: box.y + box.height * 0.6 });
}

async function release(session: Session): Promise<Stage> {
  const { locale } = session;
  const text = locale.strings.release;
  const reading = { topic: 'recipes' as const, index: 0 };
  const readingUrl = session.demo.tabUrl(reading.topic, reading.index);
  const opened = await openTabs(session, [reading, { topic: 'travel', index: 0 }, { topic: 'work', index: 2 }]);
  const readingTab = [...opened.keys()][0]!;
  await call(session, 'tabs_update', { tabId: readingTab, active: true });
  const readingPage = pageBody(await capturePage(session, readingUrl, PAGE_BESIDE_TABS), PAGE_BESIDE_TABS);

  const tab = await call<Tab>(session, 'tabs_create', { url: RELEASE_URL, active: false });
  const page = await pageAt(session, RELEASE_URL);
  await page.setViewportSize(PAGE_BESIDE_TABS);
  const rows = async (active: number) => {
    const others = await rowsOf(session, opened, active);
    return [...others.values(), { id: String(tab.id), title: RELEASE_TITLE, color: 'green', active: active === tab.id }];
  };
  const elsewhere = { address: shownAddress(readingUrl) };
  const atWork = await rows(readingTab);
  const before = atWork.slice(0, -1);

  const snapshot = await session.agent.text('chrome_page_snapshot', { tabId: tab.id });
  const ref = (role: string, name: string) => refOf(snapshot, new RegExp(`${role} "${escapeRegExp(name)}"`));
  await call(session, 'page_type', { tabId: tab.id, ref: ref('textbox', text.whatsNew), text: text.notes });
  await call(session, 'page_click', { tabId: tab.id, ref: ref('checkbox', text.privacy) });
  if (!(await page.locator('#privacy').isChecked())) throw new Error('The agent did not tick the privacy box.');

  const messages: ChatMessage[] = [
    { kind: 'user', text: text.prompt },
    toolMessage(session, 'tabs_create', RELEASE_TITLE),
    toolMessage(session, 'page_type', `"${text.whatsNew}" ← "${text.notes}"`),
    toolMessage(session, 'page_click', `"${text.privacy}"`),
    { kind: 'tool', name: ASK_USER_TOOL, detail: text.publish },
    toolMessage(session, 'page_click', `"${text.publish}"`),
    { kind: 'agent', text: text.reply },
  ];
  const [opening, asking, publishing] = [1, 4, 5];

  const question = { title: RELEASE_TITLE, message: `${text.whatsNew}: ${text.notes}\n✓ ${text.privacy}`, confirmLabel: text.publish };
  const { asked, answered, button } = await captureQuestion(session, page, tab.id, question);
  const inFront = await rows(tab.id);
  const submit = await pointOn(page, 'button', locale, 0.8);
  const front = (step: number, png: Buffer) => ({ step, address: shownAddress(RELEASE_URL), body: tabsBody([{ tabs: inFront }], pageBody(png, PAGE_BESIDE_TABS)) });
  await call(session, 'page_click', { tabId: tab.id, ref: ref('button', text.publish) });
  await page.waitForSelector('#live:not([hidden])');
  const live = await steadyScreenshot(page);
  await closeDemoTabs(session);
  return {
    messages,
    window: {
      states: [
        { step: 0, ...elsewhere, body: tabsBody([{ tabs: before }], readingPage) },
        { step: opening, ...elsewhere, body: tabsBody([{ tabs: atWork }], readingPage) },
        front(asking, asked),
        front(asking + ANSWERED.shown, answered),
        front(publishing, live),
      ],
    },
    pointers: [
      { who: 'you', points: [{ step: asking + ANSWERED.click, click: true, ...besideTabs(locale, { x: button.x - LABEL_ROOM, y: button.y }) }] },
      { who: 'agent', points: [{ step: publishing, click: true, ...submit }] },
    ],
    stillStep: asking + ANSWERED.click,
  };
}

export const scenes: Record<SceneName, SceneCapture> = { release, tabs: groupTabs, agents: workAtOnce };
