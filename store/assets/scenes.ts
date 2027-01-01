import type { Page } from 'playwright';
import { ASK_USER_TOOL } from '../../packages/protocol/src/ask.ts';
import { refOf, type Tab } from '../../e2e/support/harness.ts';
import { BOOKING_URL, shownAddress } from './demo.ts';
import { PAGE, pageBody, scaled, type ChatMessage, type Point, type Size, type Stage, type Tone } from './frame.ts';
import { textDirection, type Locale, type SceneName } from './locale.ts';
import { ANSWERED, call, captureQuestion, closeDemoTabs, groupTabs, pageAt, steadyScreenshot, toolMessage, workAtOnce, type Session } from './session.ts';

export type SceneCapture = (session: Session) => Promise<Stage>;

const BOOKING_SCALE = 1.16;
const BOOKING_ADDRESS = shownAddress(BOOKING_URL);

export const SCENE_TONES: Record<SceneName, Tone> = { booking: 'berry', tabs: 'indigo', agents: 'green' };

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const enlarged = ({ x, y }: Point): Point => ({ x: Math.round(x * BOOKING_SCALE), y: Math.round(y * BOOKING_SCALE) });

const snapshotLine = (snapshot: string, pattern: RegExp) =>
  snapshot
    .split('\n')
    .find((line) => pattern.test(line))!
    .replace(/\s*\[ref=e\d+\]/, '')
    .replace(/^[\s-]+/, '');

async function pointOn(page: Page, selector: string, locale: Locale, across: number): Promise<Point> {
  const box = (await page.locator(selector).boundingBox())!;
  const fromLeft = textDirection(locale.languageTag) === 'rtl' ? 1 - across : across;
  return enlarged({ x: box.x + box.width * fromLeft, y: box.y + box.height * 0.6 });
}

function bookingForm(locale: Locale) {
  const text = locale.strings.booking;
  return {
    fields: [
      { selector: '#name', pattern: new RegExp(`textbox "${escapeRegExp(text.name)}"`), value: text.guestName },
      { selector: '#guests', pattern: new RegExp(`spinbutton "${escapeRegExp(text.guests)}"`), value: '4' },
    ],
    submit: new RegExp(`button "${escapeRegExp(text.submit)}"`),
  };
}

async function openBooking(session: Session, viewport: Size) {
  const tab = await call<Tab>(session, 'tabs_create', { url: BOOKING_URL });
  const page = await pageAt(session, BOOKING_URL);
  await page.setViewportSize(viewport);
  const snapshot = await session.agent.text('chrome_page_snapshot', { tabId: tab.id });
  return { tab, page, snapshot };
}

async function booking(session: Session): Promise<Stage> {
  const text = session.locale.strings.booking;
  const form = bookingForm(session.locale);
  const { tab, page, snapshot } = await openBooking(session, scaled(PAGE, 1 / BOOKING_SCALE));
  const state = (step: number, png: Buffer) => ({ step, address: BOOKING_ADDRESS, body: pageBody(png) });
  const messages: ChatMessage[] = [{ kind: 'user', text: text.prompt }, toolMessage(session, 'page_snapshot', text.restaurant)];
  const states = [state(0, await steadyScreenshot(page))];
  const agentPoints = [];
  for (const field of form.fields) {
    await call(session, 'page_type', { tabId: tab.id, ref: refOf(snapshot, field.pattern), text: field.value });
    messages.push(toolMessage(session, 'page_type', `${snapshotLine(snapshot, field.pattern)} ← "${field.value}"`));
    const step = messages.length - 1;
    agentPoints.push({ step, click: true, ...(await pointOn(page, field.selector, session.locale, 0.25)) });
    states.push(state(step, await steadyScreenshot(page)));
  }

  const question = { title: text.restaurant, message: `${text.tonight}\n${text.guests}: 4\n${text.name}: ${text.guestName}`, confirmLabel: text.submit };
  const { asked, answered, button } = await captureQuestion(session, page, tab.id, question);
  const asking = messages.push({ kind: 'tool', name: ASK_USER_TOOL, detail: text.submit }) - 1;
  states.push(state(asking, asked), state(asking + ANSWERED.shown, answered));

  const submit = await pointOn(page, 'button', session.locale, 0.84);
  await call(session, 'page_click', { tabId: tab.id, ref: refOf(snapshot, form.submit) });
  await page.waitForSelector('#confirmation:not([hidden])');
  const clicking = messages.push(toolMessage(session, 'page_click', snapshotLine(snapshot, form.submit))) - 1;
  agentPoints.push({ step: clicking, click: true, ...submit });
  states.push(state(clicking, await steadyScreenshot(page)));
  messages.push({ kind: 'agent', text: text.reply });
  await closeDemoTabs(session);
  return {
    messages,
    window: { states },
    pointers: [
      { who: 'agent', points: agentPoints },
      { who: 'you', points: [{ step: asking + ANSWERED.click, click: true, ...enlarged(button) }] },
    ],
    stillStep: asking + ANSWERED.click,
  };
}

export const scenes: Record<SceneName, SceneCapture> = { booking, tabs: groupTabs, agents: workAtOnce };
