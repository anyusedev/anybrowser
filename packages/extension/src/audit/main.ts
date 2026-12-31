import { AUDIT_CHANGED, AUDIT_RETENTION_CHOICES, AUDIT_RETENTION_KEY, retentionDays } from '../background/audit.ts';
import { AuditStore } from '../background/auditStore.ts';
import { detectBrowser } from '../background/browser.ts';
import { t } from '../i18n/messages.ts';
import { localizePage } from '../i18n/page.ts';
import { byDay, callView, daysLabel, exported, matcher, type CallView } from './view.ts';

const PAGE_SIZE = 200;
const CONFIRM_MS = 4_000;

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

localizePage();

const browser = detectBrowser(chrome.runtime.getURL(''));
const store = new AuditStore();
const search = $<HTMLInputElement>('search');
const retention = $<HTMLSelectElement>('retention');
const clear = $<HTMLButtonElement>('clear');
const openCalls = new Set<string>();
let limit = PAGE_SIZE;

function element(tag: string, className: string, text = '') {
  const created = document.createElement(tag);
  created.className = className;
  created.textContent = text;
  return created;
}

function renderCall(call: CallView): HTMLDetailsElement {
  const item = document.createElement('details');
  item.className = 'call';
  item.open = openCalls.has(call.key);
  item.addEventListener('toggle', () => (item.open ? openCalls.add(call.key) : openCalls.delete(call.key)));

  const badges = element('span', 'badges');
  for (const { kind, text } of call.badges) {
    const badge = element('span', 'badge', text);
    badge.dataset.kind = kind;
    badges.append(badge);
  }
  const summary = document.createElement('summary');
  summary.append(element('span', 'time', call.time), element('span', 'tool', call.tool), badges, element('span', 'context', call.context));
  item.append(summary, element('pre', 'details', call.details));
  return item;
}

function renderDay({ day, calls }: { day: string; calls: CallView[] }): HTMLElement {
  const section = document.createElement('section');
  const list = element('div', 'day');
  list.append(...calls.map(renderCall));
  section.append(element('h2', '', day), list);
  return section;
}

async function render() {
  const { entries, more } = await store.newest(limit, matcher(search.value, browser));
  $('entries').replaceChildren(...byDay(entries.map((entry) => callView(entry, browser))).map(renderDay));
  $('older').hidden = !more;
  $('empty').hidden = entries.length > 0;
  $('empty').textContent = search.value.trim() ? t('auditNoMatch') : t('auditEmpty');
}

let rendering = false;
let stale = false;

async function refresh() {
  stale = true;
  if (rendering) return;
  rendering = true;
  try {
    while (stale) {
      stale = false;
      await render();
    }
  } finally {
    rendering = false;
  }
}

search.addEventListener('input', () => {
  limit = PAGE_SIZE;
  void refresh();
});

$('older').addEventListener('click', () => {
  limit += PAGE_SIZE;
  void refresh();
});

$('export').addEventListener('click', async () => {
  const entries = (await store.all()).map((entry) => exported(entry, browser));
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(entries, null, 2)], { type: 'application/json' }));
  link.download = `agent-browser-bridge-activity-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
});

let confirmTimer: ReturnType<typeof setTimeout> | undefined;

function askToConfirm(confirming: boolean) {
  clearTimeout(confirmTimer);
  clear.dataset.confirming = String(confirming);
  clear.textContent = confirming ? t('auditClearConfirm') : t('auditClear');
  if (confirming) confirmTimer = setTimeout(() => askToConfirm(false), CONFIRM_MS);
}

clear.addEventListener('click', async () => {
  if (clear.dataset.confirming !== 'true') return askToConfirm(true);
  askToConfirm(false);
  await store.clear();
  await refresh();
});

retention.append(...AUDIT_RETENTION_CHOICES.map((days) => new Option(daysLabel(days), String(days))));
const showRetention = (stored: unknown) => (retention.value = String(retentionDays(stored)));
void chrome.storage.local.get(AUDIT_RETENTION_KEY).then((stored) => showRetention(stored[AUDIT_RETENTION_KEY]));
retention.addEventListener('change', () => void chrome.storage.local.set({ [AUDIT_RETENTION_KEY]: Number(retention.value) }));

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === AUDIT_CHANGED) void refresh();
});
void refresh();
