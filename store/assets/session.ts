import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserContext, Page } from 'playwright';
import { ASK_USER_TOOL } from '../../packages/protocol/src/ask.ts';
import { buttonCentre, clickButton, POPOVER } from '../../e2e/support/askPopover.ts';
import { questionWindow } from '../../e2e/support/askQuestion.ts';
import { startFirefoxHarness } from '../../e2e/support/firefox/harness.ts';
import { serverUnderTest, sleep, startAgent, startHarness, type Agent, type Tab, type TabGroup } from '../../e2e/support/harness.ts';
import { serveDemo, shownAddress, type DemoSite } from './demo.ts';
import { BESIDE_TABS, COLUMN_PAGE, PAGE_BESIDE_TABS, pageBody, tabsBody, type ChatMessage, type Point, type Size, type Stage, type TabRow } from './frame.ts';
import { fill, textDirection, topics, type Locale, type Topic } from './locale.ts';

export type BrowserName = 'chrome' | 'firefox' | 'safari';

export interface Session {
  drives: 'chrome' | 'firefox';
  shownAs: BrowserName;
  agent: Agent;
  context: BrowserContext;
  demo: DemoSite;
  locale: Locale;
  close(): Promise<void>;
}

export const AGENTS: Array<{ label: string; client: string; version: string; topic: Topic }> = [
  { label: 'Claude Code', client: 'claude-code', version: '2.1.0', topic: 'travel' },
  { label: 'Codex', client: 'codex-mcp-client', version: '0.9.0', topic: 'work' },
  { label: 'VS Code', client: 'Visual Studio Code', version: '1.110.0', topic: 'recipes' },
];
const PROJECTS = mkdtempSync(join(tmpdir(), 'anybrowser-store-'));
process.once('exit', () => rmSync(PROJECTS, { recursive: true, force: true }));

function agentOptions(locale: Locale, { client, version, topic }: (typeof AGENTS)[number]) {
  const cwd = join(PROJECTS, locale.code, locale.strings.tabs.groups[topic]);
  mkdirSync(cwd, { recursive: true });
  return { agentName: client, agentVersion: version, server: { ...serverUnderTest, cwd } };
}

export function joinAgent(session: Session, agent: (typeof AGENTS)[number]) {
  const { agentName, agentVersion, server } = agentOptions(session.locale, agent);
  return startAgent(agentName, agentVersion, server);
}

const CAPTURE_SCALE = 2;
export const TOPIC_COLORS: Record<Topic, string> = { travel: 'blue', work: 'cyan', recipes: 'orange' };
export const ANSWERED = { click: 0.55, shown: 0.8 };

export async function startChromium(locale: Locale, shownAs: BrowserName): Promise<Session> {
  const harness = await startHarness({ locale: locale.languageTag, deviceScaleFactor: CAPTURE_SCALE, colorScheme: 'light', ...agentOptions(locale, AGENTS[0]!) });
  const demo = await serveDemo(harness.context, locale);
  return {
    drives: 'chrome',
    shownAs,
    agent: harness.agent,
    context: harness.context,
    demo,
    locale,
    close: () => harness.close(),
  };
}

export async function startFirefox(locale: Locale): Promise<Session> {
  const harness = await startFirefoxHarness({ ...agentOptions(locale, AGENTS[0]!), deviceScaleFactor: CAPTURE_SCALE });
  const demo = await serveDemo(harness.context, locale);
  return {
    drives: 'firefox',
    shownAs: 'firefox',
    agent: harness.agent,
    context: harness.context,
    demo,
    locale,
    close: () => harness.close(),
  };
}

export const call = <T = unknown>(session: Session, tool: string, args?: Record<string, unknown>) => session.agent.call<T>(`${session.drives}_${tool}`, args);

export const toolMessage = (session: Session, tool: string, detail?: string): ChatMessage => ({ kind: 'tool', name: `${session.shownAs}_${tool}`, detail });

export async function closeDemoTabs(session: Session) {
  const tabs = await call<Tab[]>(session, 'tabs_list');
  const ours = tabs.filter((tab) => session.demo.pages.has(tab.url));
  if (ours.length) await call(session, 'tabs_close', { tabIds: ours.map((tab) => tab.id) });
}

const FAILED_PAGE = 'chrome-error:';

export async function pageAt(session: Session, url: string) {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const pages = session.context.pages();
    const unserved = pages.find((candidate) => candidate.url().startsWith(FAILED_PAGE));
    if (unserved) await unserved.goto(url);
    const page = unserved ?? pages.find((candidate) => candidate.url() === url);
    if (page) {
      await page.waitForLoadState();
      return page;
    }
    await sleep(100);
  }
  throw new Error(`The tab for ${url} did not open.`);
}

export async function steadyScreenshot(page: Page) {
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  let previous = await page.screenshot({ caret: 'initial' });
  for (let attempt = 0; attempt < 10; attempt += 1) {
    await sleep(120);
    const next = await page.screenshot({ caret: 'initial' });
    if (next.equals(previous)) return next;
    previous = next;
  }
  return previous;
}

export async function capturePage(session: Session, url: string, size: Size, ready = 'body') {
  const page = await session.context.newPage();
  try {
    await page.setViewportSize(size);
    await page.goto(url);
    await page.waitForSelector(ready);
    return await steadyScreenshot(page);
  } finally {
    await page.close();
  }
}

export interface Question {
  title: string;
  message: string;
  confirmLabel: string;
}

interface ShownQuestion {
  button: Point;
  screenshot(): Promise<Buffer>;
  confirm(): Promise<void>;
  closed(): Promise<unknown>;
}

const QUESTION_WINDOW = { width: 400, top: 16, side: 24, titleBar: 28 };

async function questionOverPage(session: Session, page: Page): Promise<ShownQuestion> {
  const shown = await questionWindow(session.context);
  const titleBar = session.shownAs === 'chrome' ? QUESTION_WINDOW.titleBar : 0;
  await shown.setViewportSize({ width: QUESTION_WINDOW.width, height: 600 });
  if (!titleBar) await shown.addStyleTag({ content: '#site { display: none; }' });
  const button = (await shown.locator('#confirm').boundingBox())!;
  const screenshot = async () => {
    const image = `data:image/png;base64,${(await shown.locator('#question').screenshot()).toString('base64')}`;
    const overlay = await page.evaluateHandle(
      async ({ image, titleBar, width, top, side }) => {
        const frame = document.createElement('div');
        frame.style.cssText = `position:fixed;z-index:2147483647;top:${top}px;inset-inline-end:${side}px;width:${width}px;padding-top:${titleBar}px;border-radius:10px;overflow:hidden;background:#e7e5e4;box-shadow:0 0 0 1px rgb(28 25 23 / .15),0 16px 40px -12px rgb(28 25 23 / .4)`;
        const picture = new Image(width);
        picture.style.display = 'block';
        picture.src = image;
        await picture.decode();
        frame.append(picture);
        document.body.append(frame);
        return frame;
      },
      { image, ...QUESTION_WINDOW, titleBar },
    );
    const png = await steadyScreenshot(page);
    await overlay.evaluate((frame) => frame.remove());
    return png;
  };
  const size = page.viewportSize()!;
  const left = textDirection(session.locale.languageTag) === 'rtl' ? QUESTION_WINDOW.side : size.width - QUESTION_WINDOW.width - QUESTION_WINDOW.side;
  return {
    button: { x: left + button.x + button.width / 2, y: QUESTION_WINDOW.top + titleBar + button.y + button.height / 2 },
    screenshot,
    async confirm() {
      await shown.locator('#confirm').hover();
      await sleep(500);
      await shown.locator('#confirm').click();
    },
    closed: async () => shown.isClosed() || shown.waitForEvent('close'),
  };
}

async function questionInPage(page: Page): Promise<ShownQuestion> {
  await page.locator(POPOVER).waitFor({ state: 'attached' });
  return {
    button: await buttonCentre(page, 'confirm'),
    screenshot: () => steadyScreenshot(page),
    async confirm() {
      await clickButton(page, 'confirm');
      await sleep(150);
    },
    closed: () => page.locator(POPOVER).waitFor({ state: 'detached' }),
  };
}

export async function captureQuestion(session: Session, page: Page, tabId: number, question: Question) {
  const answer = session.agent.call<{ answer: string }>(ASK_USER_TOOL, { browser: session.drives, tabId, ...question });
  const shown = await (session.drives === 'chrome' ? questionOverPage(session, page) : questionInPage(page));
  const asked = await shown.screenshot();
  await shown.confirm();
  const answered = await shown.screenshot();
  const result = await answer;
  if (result.answer !== 'confirmed') throw new Error(`The question was ${result.answer}, not confirmed.`);
  await shown.closed();
  return { asked, answered, button: shown.button };
}

export async function openTabs(session: Session, wanted: Array<{ topic: Topic; index: number }>) {
  const opened = new Map<number, { topic: Topic; index: number }>();
  for (const place of wanted) {
    const page = await session.context.newPage();
    await page.goto(session.demo.tabUrl(place.topic, place.index));
    const tabs = await call<Tab[]>(session, 'tabs_list');
    const tab = tabs.find(({ id, url }) => session.demo.pages.has(url) && !opened.has(id));
    if (!tab) throw new Error(`The browser did not list the tab for ${page.url()}.`);
    opened.set(tab.id, place);
  }
  return opened;
}

export async function rowsOf(session: Session, opened: Map<number, { topic: Topic }>, active: number): Promise<Map<number, TabRow>> {
  const tabs = await call<Tab[]>(session, 'tabs_list');
  return new Map(
    tabs.filter((tab) => opened.has(tab.id)).map((tab) => [tab.id, { id: String(tab.id), title: tab.title, color: TOPIC_COLORS[opened.get(tab.id)!.topic], active: tab.id === active }]),
  );
}

async function openMixedTabs(session: Session) {
  const text = session.locale.strings.tabs;
  const longest = Math.max(...topics.map((topic) => text.pages[topic].length));
  const mixed = Array.from({ length: longest }, (_, index) => topics.map((topic) => ({ topic, index }))).flat();
  return openTabs(session, mixed.filter(({ topic, index }) => index < text.pages[topic].length));
}

async function applyPlan(session: Session, opened: Map<number, { topic: Topic }>, active: number) {
  const plan = topics.map((topic) => ({
    title: session.locale.strings.tabs.groups[topic],
    color: TOPIC_COLORS[topic],
    tabIds: [...opened].filter(([, place]) => place.topic === topic).map(([id]) => id),
  }));
  await call(session, 'plan_apply', { groups: plan });
  const groups = await call<TabGroup[]>(session, 'tab_groups_list');
  const rows = await rowsOf(session, opened, active);
  return plan.map(({ title }) => {
    const group = groups.find((candidate) => candidate.title === title)!;
    return { title: group.title, color: group.color, tabs: group.tabIds.map((id) => rows.get(id)!) };
  });
}

export async function groupTabs(session: Session): Promise<Stage> {
  const text = session.locale.strings.tabs;
  const opened = await openMixedTabs(session);
  const active = [...opened.keys()][0]!;
  const before = await rowsOf(session, opened, active);
  const url = session.demo.tabUrl('travel', 0);
  const page = pageBody(await capturePage(session, url, PAGE_BESIDE_TABS), PAGE_BESIDE_TABS);
  const sections = await applyPlan(session, opened, active);
  await closeDemoTabs(session);

  const address = shownAddress(url);
  return {
    messages: [
      { kind: 'user', text: text.prompt },
      toolMessage(session, 'tabs_list'),
      toolMessage(session, 'plan_apply', sections.map((section) => section.title).join(' · ')),
      { kind: 'agent', text: fill(text.reply, { tabs: opened.size, groups: sections.length }) },
    ],
    window: {
      states: [
        { step: 0, address, body: tabsBody([{ tabs: [...before.values()] }], page) },
        { step: 2, address, body: tabsBody(sections, page) },
      ],
    },
  };
}

const DUPLICATES = {
  prompt: 'Close my duplicate tabs, but ask me first.',
  question: { title: 'Close 3 duplicate tabs?', message: 'Two copies of Hotels in Alfama and one of Flights to Lisbon.', confirmLabel: 'Close tabs' },
  reply: 'Done. I closed 3 duplicates. You have 4 tabs left.',
  tabs: [
    { topic: 'travel', index: 2 },
    { topic: 'travel', index: 1 },
    { topic: 'travel', index: 0 },
    { topic: 'travel', index: 1 },
    { topic: 'recipes', index: 0 },
    { topic: 'travel', index: 1 },
    { topic: 'travel', index: 0 },
  ] satisfies Array<{ topic: Topic; index: number }>,
};

export async function closeDuplicates(session: Session): Promise<Stage> {
  const opened = await openTabs(session, DUPLICATES.tabs);
  const active = [...opened.keys()][0]!;
  const before = await rowsOf(session, opened, active);
  const page = await pageAt(session, session.demo.tabUrl('travel', 2));
  await page.bringToFront();
  await page.setViewportSize(PAGE_BESIDE_TABS);
  const quiet = await steadyScreenshot(page);
  const { asked, answered, button } = await captureQuestion(session, page, active, DUPLICATES.question);

  const seen = new Set<string>();
  const extra = [...before].filter(([, row]) => seen.size === seen.add(row.title).size).map(([id]) => id);
  await call(session, 'tabs_close', { tabIds: extra });
  const after = await rowsOf(session, opened, active);
  await closeDemoTabs(session);

  const address = shownAddress(session.demo.tabUrl('travel', 2));
  const body = (rows: Map<number, TabRow>, png: Buffer) => tabsBody([{ tabs: [...rows.values()] }], pageBody(png, PAGE_BESIDE_TABS));
  return {
    stillStep: 2 + ANSWERED.click,
    messages: [
      { kind: 'user', text: DUPLICATES.prompt },
      toolMessage(session, 'tabs_list'),
      { kind: 'tool', name: ASK_USER_TOOL, detail: DUPLICATES.question.title },
      toolMessage(session, 'tabs_close', `${extra.length} tabs`),
      { kind: 'agent', text: DUPLICATES.reply },
    ],
    window: {
      states: [
        { step: 0, address, body: body(before, quiet) },
        { step: 2, address, body: body(before, asked) },
        { step: 2 + ANSWERED.shown, address, body: body(before, answered) },
        { step: 3, address, body: body(after, quiet) },
      ],
    },
    pointers: [{ who: 'you', points: [{ step: 2 + ANSWERED.click, x: button.x + BESIDE_TABS.x, y: button.y, click: true }] }],
  };
}

const HISTORY = {
  prompt: 'Find the pasta recipe I was reading and open it again.',
  query: 'pasta',
  reply: 'Found it in your history. Easy weeknight pasta is open again.',
};

export async function findInHistory(session: Session): Promise<Stage> {
  const recipe = { topic: 'recipes' as Topic, index: 0 };
  const recipeUrl = session.demo.tabUrl(recipe.topic, recipe.index);
  const visited = await session.context.newPage();
  await visited.goto(recipeUrl);
  const title = await visited.title();
  await visited.close();

  const opened = await openTabs(session, [{ topic: 'travel', index: 0 }, { topic: 'work', index: 0 }, { topic: 'travel', index: 1 }, { topic: 'work', index: 1 }, { topic: 'work', index: 2 }]);
  const before = await rowsOf(session, opened, [...opened.keys()][0]!);
  const travel = await capturePage(session, session.demo.tabUrl('travel', 0), PAGE_BESIDE_TABS);
  const found = await call<Array<{ url: string }>>(session, 'history_search', { text: HISTORY.query });
  if (!found.some((entry) => entry.url === recipeUrl)) throw new Error('The history search did not find the recipe.');
  const reopened = await call<Tab>(session, 'tabs_create', { url: recipeUrl });
  opened.set(reopened.id, recipe);
  const reading = await capturePage(session, recipeUrl, PAGE_BESIDE_TABS);
  const after = await rowsOf(session, opened, reopened.id);
  await closeDemoTabs(session);

  const body = (rows: Map<number, TabRow>, png: Buffer) => tabsBody([{ tabs: [...rows.values()] }], pageBody(png, PAGE_BESIDE_TABS));
  return {
    messages: [
      { kind: 'user', text: HISTORY.prompt },
      toolMessage(session, 'history_search', `"${HISTORY.query}"`),
      toolMessage(session, 'tabs_create', title),
      { kind: 'agent', text: HISTORY.reply },
    ],
    window: {
      states: [
        { step: 0, address: shownAddress(session.demo.tabUrl('travel', 0)), body: body(before, travel) },
        { step: 2, address: shownAddress(session.demo.tabUrl(recipe.topic, recipe.index)), body: body(after, reading) },
      ],
    },
  };
}


export async function workAtOnce(session: Session): Promise<Stage> {
  const { groups } = session.locale.strings.tabs;
  const joined: Agent[] = [];
  try {
    const columns = [];
    for (const [order, info] of AGENTS.entries()) {
      const agent = order === 0 ? session.agent : await joinAgent(session, info);
      if (order > 0) joined.push(agent);
      await agent.waitUntilConnected();
      const [first, second] = [session.demo.tabUrl(info.topic, 0), session.demo.tabUrl(info.topic, 1)];
      const opened = await agent.call<{ id: number }>(`${session.drives}_windows_create`, { url: first });
      await agent.call(`${session.drives}_tabs_create`, { url: second, windowId: opened.id });
      columns.push({
        name: info.label,
        task: groups[info.topic],
        tools: [`${session.shownAs}_windows_create`, `${session.shownAs}_tabs_create`],
        pages: [
          { address: shownAddress(first), body: pageBody(await capturePage(session, first, COLUMN_PAGE), COLUMN_PAGE) },
          { address: shownAddress(second), body: pageBody(await capturePage(session, second, COLUMN_PAGE), COLUMN_PAGE) },
        ],
      });
    }
    await closeDemoTabs(session);
    return { messages: [], columns, beats: 5, window: { states: [] } };
  } finally {
    for (const agent of joined) await agent.close();
  }
}
