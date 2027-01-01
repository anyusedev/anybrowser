import type { LiveController, LiveFrame, LiveInputEvent, LiveTab, LiveUpdate } from '@anybrowser/protocol';
import { Host, textsOf } from './host.ts';
import { appended, buttonOf, Clicks, keyComboOf, mouseEvent, pagePoint, wheelEvent } from './input.ts';

declare const VERSION: string;

const POLL_TOOL = 'browser_live_poll';
const CONTROL_TOOL = 'browser_live_control';
const INPUT_TOOL = 'browser_live_input';
const WAIT_MS = 8_000;
const POLL_GAP_MS = { focus: 40, tiles: 250 };
const RETRY_MS = [1_000, 2_000, 5_000, 15_000, 30_000];
const MAX_EVENTS = 50;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const allTabs = $<HTMLButtonElement>('all-tabs');
const status = $('status');
const control = $<HTMLButtonElement>('control');
const expand = $<HTMLButtonElement>('expand');
const problem = $('problem');
const stage = $('stage');
const picture = $<HTMLImageElement>('picture');
const keyboard = $<HTMLTextAreaElement>('keyboard');
const overlay = $('overlay');
const overlayText = $('overlay-text');
const restart = $<HTMLButtonElement>('restart');
const address = $('address');
const tabList = $('tabs');
const empty = $('empty');

const host = new Host();
const viewer = crypto.getRandomValues(new Uint32Array(2)).join('-');
const clicks = new Clicks();
const frames = new Map<number, LiveFrame>();
const tiles = new Map<number, HTMLLIElement>();

let instance: string | undefined;
let tabs: LiveTab[] = [];
let controller: LiveController = 'agent';
let cursor = 0;
let focused: number | undefined;
let restarting: number | undefined;
let loaded = false;
let polling = false;
let closed = false;
let failures = 0;
let hintTimer: ReturnType<typeof setTimeout> | undefined;
let wake = () => {};
let queue: LiveInputEvent[] = [];
let sending = false;
let heldButton: LiveInputEvent['button'];

const target = () => (instance === undefined ? {} : { instance });
const focusedTab = () => tabs.find(({ id }) => id === focused);
const pictureOf = ({ data }: LiveFrame) => `data:image/jpeg;base64,${data}`;
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    wake = () => {
      clearTimeout(timer);
      resolve();
    };
  });
}

function addressOf(url: string) {
  try {
    const { host: name, pathname } = new URL(url);
    return `${name}${pathname === '/' ? '' : pathname}` || url;
  } catch {
    return url;
  }
}

const hostOf = (url: string) => addressOf(url).split('/')[0] ?? '';

function showProblem(text?: string) {
  problem.hidden = !text;
  problem.textContent = text ?? '';
}

function createTile(id: number): HTMLLIElement {
  const item = document.createElement('li');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'tab';
  const thumbnail = document.createElement('span');
  thumbnail.className = 'thumbnail';
  const label = document.createElement('span');
  label.className = 'label';
  const title = document.createElement('span');
  title.className = 'title';
  const detail = document.createElement('span');
  detail.className = 'detail';
  label.append(title, detail);
  button.append(thumbnail, label);
  button.addEventListener('click', () => focusOn(id));
  item.append(button);
  return item;
}

const PICTURE_TEXT = { streaming: 'Waiting for a picture', stopped: 'Picture stopped', unavailable: 'No picture of this page' };

function renderTile(tab: LiveTab): HTMLLIElement {
  const item = tiles.get(tab.id) ?? createTile(tab.id);
  tiles.set(tab.id, item);
  const title = tab.title || addressOf(tab.url);
  item.querySelector('.title')!.textContent = title;
  item.querySelector('.detail')!.textContent = [hostOf(tab.url), tab.agent].filter(Boolean).join(' · ');
  item.querySelector('.tab')!.setAttribute('aria-current', String(tab.id === focused));
  item.querySelector<HTMLElement>('.tab')!.title = title;
  const thumbnail = item.querySelector<HTMLElement>('.thumbnail')!;
  const frame = tab.picture === 'streaming' ? frames.get(tab.id) : undefined;
  if (!frame) {
    thumbnail.replaceChildren(PICTURE_TEXT[tab.picture]);
    return item;
  }
  let image = thumbnail.querySelector('img');
  if (!image) {
    image = document.createElement('img');
    image.alt = '';
    thumbnail.replaceChildren(image);
  }
  if (image.src !== pictureOf(frame)) image.src = pictureOf(frame);
  return item;
}

function renderStage() {
  const tab = focusedTab();
  stage.hidden = !tab;
  allTabs.hidden = !tab;
  if (!tab) return;
  const frame = frames.get(tab.id);
  if (frame) picture.src = pictureOf(frame);
  else picture.removeAttribute('src');
  picture.alt = `Live picture of ${tab.title || tab.url}`;
  address.textContent = addressOf(tab.url);
  keyboard.disabled = controller !== 'user';
  if (hintTimer) return;
  overlay.hidden = tab.picture === 'streaming' && frame !== undefined;
  overlayText.textContent = PICTURE_TEXT[tab.picture];
  restart.hidden = tab.picture === 'streaming';
}

function statusText() {
  if (controller === 'user') return 'You have control. Agents are paused.';
  if (!loaded) return 'Connecting to your browser';
  return tabs.length === 1 ? 'Watching 1 tab' : `Watching ${tabs.length} tabs`;
}

function render() {
  if (focused !== undefined && !focusedTab()) focused = undefined;
  document.body.dataset.controller = controller;
  document.body.dataset.focus = String(focused !== undefined);
  document.body.dataset.display = host.context.displayMode === 'fullscreen' ? 'fullscreen' : 'inline';
  status.textContent = statusText();
  control.hidden = !loaded || (tabs.length === 0 && controller === 'agent');
  control.textContent = controller === 'user' ? 'Hand back' : 'Take over';
  expand.hidden = !host.context.availableDisplayModes?.includes('fullscreen');
  const expandLabel = host.context.displayMode === 'fullscreen' ? 'Make the view smaller' : 'Make the view larger';
  expand.title = expandLabel;
  expand.setAttribute('aria-label', expandLabel);
  renderStage();
  const items = tabs.map(renderTile);
  const isSameOrder = items.length === tabList.children.length && items.every((item, index) => item === tabList.children[index]);
  if (!isSameOrder) tabList.replaceChildren(...items);
  tabList.hidden = tabs.length === 0 || (focused !== undefined && tabs.length === 1);
  empty.hidden = !loaded || tabs.length > 0;
}

function accept(update: LiveUpdate) {
  loaded = true;
  cursor = update.cursor;
  controller = update.controller;
  tabs = update.tabs;
  for (const frame of update.frames) frames.set(frame.tabId, frame);
  for (const id of frames.keys()) if (!tabs.some((tab) => tab.id === id)) frames.delete(id);
  for (const id of tiles.keys()) if (!tabs.some((tab) => tab.id === id)) tiles.delete(id);
  render();
}

async function poll() {
  const restartTabId = restarting;
  restarting = undefined;
  const asked = focused;
  const update = JSON.parse(
    await host.callTool(POLL_TOOL, {
      ...target(),
      viewer,
      after: cursor,
      waitMs: loaded ? WAIT_MS : 0,
      ...(asked !== undefined && { focusTabId: asked }),
      ...(restartTabId !== undefined && { restartTabId }),
    }),
  ) as LiveUpdate;
  accept(update);
}

async function keepPolling() {
  if (polling) return;
  polling = true;
  while (!closed && document.visibilityState === 'visible') {
    try {
      await poll();
      failures = 0;
      showProblem();
      await pause(focused === undefined ? POLL_GAP_MS.tiles : POLL_GAP_MS.focus);
    } catch (error) {
      showProblem(messageOf(error));
      await pause(RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]!);
    }
  }
  polling = false;
}

function focusOn(id: number | undefined) {
  focused = id;
  render();
  wake();
  if (controller === 'user' && id !== undefined) keyboard.focus({ preventScroll: true });
}

async function setController(next: LiveController) {
  control.disabled = true;
  try {
    ({ controller } = JSON.parse(await host.callTool(CONTROL_TOOL, { ...target(), controller: next })) as { controller: LiveController });
    showProblem();
    if (controller === 'user') focusOn(focused ?? [...tabs].sort((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))[0]?.id);
    render();
  } catch (error) {
    showProblem(messageOf(error));
  } finally {
    control.disabled = false;
  }
}

function hint(text: string) {
  clearTimeout(hintTimer);
  overlay.hidden = false;
  restart.hidden = true;
  overlayText.textContent = text;
  hintTimer = setTimeout(() => {
    hintTimer = undefined;
    render();
  }, 2_500);
}

async function flush() {
  if (sending) return;
  sending = true;
  while (queue.length && focused !== undefined) {
    const events = queue.slice(0, MAX_EVENTS);
    queue = queue.slice(MAX_EVENTS);
    try {
      await host.callTool(INPUT_TOOL, { ...target(), tabId: focused, events });
    } catch (error) {
      queue = [];
      showProblem(messageOf(error));
    }
  }
  sending = false;
}

function input(event: LiveInputEvent) {
  if (controller !== 'user' || focused === undefined) return;
  queue = appended(queue, event);
  void flush();
}

function pointOn(event: MouseEvent) {
  const frame = focused === undefined ? undefined : frames.get(focused);
  return frame && pagePoint(event, picture.getBoundingClientRect(), frame);
}

picture.addEventListener('pointerdown', (event) => {
  event.preventDefault();
  if (controller !== 'user') return hint('Take over to click and type here.');
  const point = pointOn(event);
  const button = buttonOf(event.button);
  if (!point || !button) return;
  picture.setPointerCapture(event.pointerId);
  keyboard.focus({ preventScroll: true });
  heldButton = button;
  input(mouseEvent('mouse_down', point, event, button, clicks.press(event.timeStamp, event.clientX, event.clientY)));
});

picture.addEventListener('pointermove', (event) => {
  const point = pointOn(event);
  if (point) input(mouseEvent('mouse_move', point, event, heldButton));
});

const release = (event: PointerEvent) => {
  const point = pointOn(event);
  const button = heldButton;
  heldButton = undefined;
  if (point && button) input(mouseEvent('mouse_up', point, event, button, clicks.count));
};
picture.addEventListener('pointerup', release);
picture.addEventListener('pointercancel', release);
picture.addEventListener('contextmenu', (event) => event.preventDefault());
picture.addEventListener(
  'wheel',
  (event) => {
    if (controller !== 'user') return;
    event.preventDefault();
    const point = pointOn(event);
    if (point) input(wheelEvent(point, event));
  },
  { passive: false },
);

keyboard.addEventListener('keydown', (event) => {
  const key = keyComboOf(event);
  if (key === undefined) return;
  event.preventDefault();
  input({ type: 'key', key });
});
function typed() {
  const text = keyboard.value;
  keyboard.value = '';
  if (text) input({ type: 'text', text });
}
keyboard.addEventListener('input', (event) => {
  if (!(event as InputEvent).isComposing) typed();
});
keyboard.addEventListener('compositionend', typed);

allTabs.addEventListener('click', () => focusOn(undefined));
control.addEventListener('click', () => void setController(controller === 'user' ? 'agent' : 'user'));
expand.addEventListener('click', () => {
  const mode = host.context.displayMode === 'fullscreen' ? 'inline' : 'fullscreen';
  host.requestDisplayMode(mode).catch((error) => showProblem(messageOf(error)));
});
restart.addEventListener('click', () => {
  restarting = focused;
  cursor = 0;
  wake();
});
document.addEventListener('visibilitychange', () => void (loaded && keepPolling()));

host.onContext = () => {
  const { theme, styles, safeAreaInsets } = host.context;
  const root = document.documentElement;
  if (theme) root.style.colorScheme = theme;
  for (const [name, value] of Object.entries(styles?.variables ?? {})) if (value) root.style.setProperty(name, value);
  if (safeAreaInsets) {
    const { top, right, bottom, left } = safeAreaInsets;
    document.body.style.margin = `${top}px ${right}px ${bottom}px ${left}px`;
  }
  render();
};

host.onToolResult = (result) => {
  const texts = textsOf(result);
  if (result.isError) return showProblem(texts.join('\n'));
  try {
    ({ instance } = JSON.parse(texts.find((text) => text.startsWith('{')) ?? '{}') as { instance?: string });
  } catch {
    instance = undefined;
  }
  void keepPolling();
};

host.onTeardown = () => {
  closed = true;
  wake();
};

new ResizeObserver(() => {
  if (host.context.displayMode !== 'fullscreen') host.reportHeight(Math.ceil(document.body.getBoundingClientRect().height));
}).observe(document.body);

void host.connect(VERSION).catch((error) => showProblem(messageOf(error)));
