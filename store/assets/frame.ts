import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { arrowSvg, AGENT_COLOR, INK, markSvg } from './art.ts';
import { escapeHtml, pngDataUri } from './html.ts';
import { textDirection, type Caption } from './locale.ts';

export interface Size {
  width: number;
  height: number;
}

export interface Layout extends Size {
  stageTop: number;
}

export const SCREENSHOT_LAYOUT: Layout = { width: 1280, height: 800, stageTop: 204 };
export const VIDEO_LAYOUT: Layout = { width: 1280, height: 720, stageTop: 168 };
const MARGIN = 56;
const CHAT_WIDTH = 372;
const GAP = 24;
const TITLE_BAR = 48;
const SIDEBAR = 316;

const WIDE_WINDOW_WIDTH = SCREENSHOT_LAYOUT.width - 2 * MARGIN;
const WINDOW_WIDTH = WIDE_WINDOW_WIDTH - CHAT_WIDTH - GAP;
const WINDOW_HEIGHT = SCREENSHOT_LAYOUT.height - SCREENSHOT_LAYOUT.stageTop - TITLE_BAR;
export const PAGE: Size = { width: WINDOW_WIDTH, height: WINDOW_HEIGHT };
export const PAGE_BESIDE_TABS: Size = { width: WINDOW_WIDTH - SIDEBAR, height: WINDOW_HEIGHT };
export const BESIDE_TABS = { x: SIDEBAR, y: 0 };
const COLUMN_GAP = 22;
const COLUMN_HEADER = 156;
export const COLUMN_PAGE: Size = { width: Math.floor((WIDE_WINDOW_WIDTH - 2 * COLUMN_GAP) / 3), height: WINDOW_HEIGHT - COLUMN_HEADER };

export const scaled = (size: Size, factor: number): Size => ({ width: Math.round(size.width * factor), height: Math.round(size.height * factor) });

export const PRODUCT_NAME = 'anybrowser';

const ICON = readFileSync(join(import.meta.dirname, '../../packages/extension/icons/icon.svg'));
export const ICON_URI = `data:image/svg+xml;base64,${ICON.toString('base64')}`;

export const GROUP_COLORS: Record<string, string> = {
  grey: '#5f6368',
  blue: '#1a73e8',
  red: '#d93025',
  yellow: '#e37400',
  green: '#188038',
  pink: '#d01884',
  purple: '#a142f4',
  cyan: '#007b83',
  orange: '#f26b1d',
};

export const colorOf = (color: string) => GROUP_COLORS[color] ?? GROUP_COLORS.grey!;

export const TONES = {
  green: '#0b6b4f',
  clay: '#b5411c',
  ocean: '#0d5378',
};
export type Tone = keyof typeof TONES;

export type ChatMessage = { kind: 'user' | 'agent'; text: string } | { kind: 'tool'; name: string; detail?: string };

export interface ChatLabels {
  you: string;
  agent: string;
}

export interface WindowState {
  step: number;
  body: string;
  address?: string;
}

export interface Point {
  x: number;
  y: number;
}

export interface Pointer {
  who: 'you' | 'agent';
  points: Array<Point & { step: number; click?: boolean }>;
}

export interface Column {
  name: string;
  task: string;
  tools: string[];
  pages: Array<{ address: string; body: string }>;
}

export interface Stage {
  messages: ChatMessage[];
  columns?: Column[];
  beats?: number;
  window: { states: WindowState[] };
  pointers?: Pointer[];
  stillStep?: number;
}

export interface Slide {
  tone: Tone;
  caption: Caption;
  stage: Stage;
}

export interface TabRow {
  id: string;
  title: string;
  color: string;
  active?: boolean;
}

export interface TabSection {
  title?: string;
  color?: string;
  tabs: TabRow[];
}

const CJK_FONTS: Record<string, string[]> = {
  ja: ["'Hiragino Sans'", "'Yu Gothic'", "'Noto Sans CJK JP'"],
  'zh-CN': ["'PingFang SC'", "'Microsoft YaHei'", "'Noto Sans CJK SC'"],
  'zh-TW': ["'PingFang TC'", "'Microsoft JhengHei'", "'Noto Sans CJK TC'"],
  ko: ["'Apple SD Gothic Neo'", "'Malgun Gothic'", "'Noto Sans CJK KR'"],
};

export function fontStack(languageTag: string) {
  const preferred = CJK_FONTS[languageTag] ?? [];
  const others = Object.values(CJK_FONTS).flat().filter((font) => !preferred.includes(font));
  return ['system-ui', '-apple-system', "'Segoe UI'", ...preferred, ...others, 'sans-serif'].join(', ');
}

export const displayStack = (languageTag: string) => `'Inter Display', ${fontStack(languageTag)}`;

const styles = (layout: Layout, languageTag: string) => `
  * { box-sizing: border-box; }
  html, body { margin: 0; }
  body { width: ${layout.width}px; height: ${layout.height}px; overflow: hidden; font-family: ${fontStack(languageTag)}; color: ${INK}; background: ${TONES.green}; }
  .frame { position: absolute; inset: 0; overflow: hidden; color: #fff; }
  .giant { position: absolute; width: 760px; height: 905px; inset-inline-end: -150px; top: -210px; opacity: 0.09; }
  header { position: absolute; left: ${MARGIN}px; right: ${MARGIN}px; top: 0; height: ${layout.stageTop}px; padding: 28px 0 14px; display: flex; flex-direction: column; justify-content: safe center; }
  h1 { margin: 0; font-family: ${displayStack(languageTag)}; font-size: 62px; line-height: 1.08; font-weight: 700; letter-spacing: -0.022em; text-wrap: balance; }
  :lang(ar) h1, :lang(fa) h1, :lang(he) h1, :lang(hi) h1, :lang(ja) h1, :lang(ko) h1, :lang(zh) h1 { letter-spacing: 0; }
  .subline { margin: 12px 0 0; font-size: 23px; line-height: 1.35; opacity: 0.92; text-wrap: pretty; }
  .stage { position: absolute; left: ${MARGIN}px; right: ${MARGIN}px; top: ${layout.stageTop}px; bottom: 0; display: flex; align-items: stretch; gap: ${GAP}px; }

  .chat { width: ${CHAT_WIDTH}px; flex: none; display: flex; flex-direction: column; gap: 12px; overflow: hidden; padding-bottom: 8px; }
  .who { font-size: 14px; font-weight: 600; opacity: 0.85; margin: 0 4px 5px; }
  .user { align-self: flex-end; max-width: 94%; }
  .user .who { text-align: end; }
  .user p, .agent p { margin: 0; padding: 13px 17px; border-radius: 20px; font-size: 19px; line-height: 1.4; overflow-wrap: anywhere; }
  .user p { background: #fff; color: ${INK}; border-end-end-radius: 5px; }
  .agent p { background: ${INK}; color: #fff; border-end-start-radius: 5px; }
  .tool { direction: ltr; text-align: left; display: flex; align-items: flex-start; gap: 10px; padding: 0 4px; }
  .tool svg { flex: none; width: 20px; height: 20px; margin-top: 1px; }
  .tool div { min-width: 0; font: 600 16px/22px ui-monospace, 'SF Mono', 'JetBrains Mono', Menlo, Consolas, monospace; }
  .tool small { display: block; font-weight: 400; font-size: 14px; line-height: 20px; opacity: 0.85; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

  .columns { flex: 1; display: grid; grid-template-columns: repeat(3, ${COLUMN_PAGE.width}px); justify-content: space-between; }
  .column { display: flex; flex-direction: column; }
  .lead { height: ${COLUMN_HEADER}px; flex: none; }
  .lead h2 { margin: 0; display: flex; align-items: center; gap: 12px; font-family: ${displayStack(languageTag)}; font-size: 30px; line-height: 36px; font-weight: 700; letter-spacing: -0.018em; }
  .lead h2 i { width: 14px; height: 14px; border-radius: 50%; background: #4be38f; }
  .lead p { margin: 2px 0 11px; font-size: 20px; line-height: 27px; opacity: 0.92; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lead .tool { margin-bottom: 8px; }
  .column .bar span { margin-right: 0; }

  .window { position: relative; flex: 1; min-width: 0; margin-bottom: -24px; background: #fff; color: ${INK}; border-radius: 16px 16px 0 0; overflow: hidden; box-shadow: 0 2px 0 rgba(255, 255, 255, 0.5) inset, 0 18px 50px rgba(10, 8, 40, 0.38); }
  .bar { direction: ltr; border-radius: 16px 16px 0 0; height: ${TITLE_BAR}px; display: flex; align-items: center; gap: 9px; padding: 0 18px; background: #eceaf1; border-bottom: 1px solid #dad7e3; }
  .bar i { width: 13px; height: 13px; border-radius: 50%; background: #ff5f57; }
  .bar i:nth-child(2) { background: #febc2e; }
  .bar i:nth-child(3) { background: #28c840; }
  .bar span { flex: 1; margin: 0 66px 0 14px; height: 30px; border-radius: 15px; background: #fff; color: #57546a; font-size: 15px; line-height: 30px; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 0 16px; }
  .state { position: absolute; inset: 0; background: #fff; border-radius: inherit; overflow: hidden; }
  .body { position: relative; height: ${WINDOW_HEIGHT}px; overflow: hidden; display: flex; }
  .body > img { display: block; flex: none; }

  .tabs { width: ${SIDEBAR}px; flex: none; height: 100%; background: #f6f5f9; border-inline-end: 1px solid #e2e0ea; padding: 12px; display: flex; flex-direction: column; gap: 9px; }
  .section { display: flex; flex-direction: column; gap: 2px; }
  .chip { align-self: flex-start; max-width: 100%; color: #fff; font-size: 16px; line-height: 20px; font-weight: 650; padding: 4px 11px 5px; border-radius: 9px; margin-bottom: 3px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tab { position: relative; display: flex; align-items: center; gap: 11px; height: 37px; padding: 0 10px; border-radius: 9px; font-size: 16px; line-height: 22px; color: #33313f; }
  .tab.active { background: #fff; box-shadow: 0 1px 3px rgba(20, 16, 50, 0.18); }
  .tab b { min-width: 0; font-weight: 450; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .tab i { flex: none; width: 22px; height: 22px; border-radius: 6px; color: #fff; font: 700 13px/22px system-ui, sans-serif; text-align: center; font-style: normal; }
  .section.grouped { position: relative; padding-inline-start: 12px; }
  .section.grouped .chip { margin-inline-start: -12px; }
  .section.grouped u { position: absolute; inset-inline-start: 2px; top: 34px; bottom: 2px; width: 4px; border-radius: 2px; }

  .results { flex: 1; padding: 30px 28px; display: flex; flex-direction: column; gap: 26px; }
  .results p { margin: 0; display: flex; flex-direction: column; gap: 9px; }
  .results b { width: 62%; height: 15px; border-radius: 8px; background: #a9bdf0; }
  .results i { width: 92%; height: 10px; border-radius: 5px; background: #e5e3ec; }
  .results i:last-child { width: 70%; }

  .pointers { position: absolute; left: 0; top: ${TITLE_BAR}px; width: ${WINDOW_WIDTH}px; height: ${WINDOW_HEIGHT}px; direction: ltr; }
  .pointer { position: absolute; left: 0; top: 0; filter: drop-shadow(0 4px 8px rgba(10, 8, 40, 0.35)); }
  .pointer .arrow { display: block; margin: -3px 0 0 -3px; }
  .pointer em { position: absolute; left: 20px; top: 25px; font-style: normal; font-size: 16px; line-height: 20px; font-weight: 650; color: #fff; padding: 4px 11px 5px; border-radius: 4px 13px 13px 13px; white-space: nowrap; border: 2px solid #fff; }
  .ring { position: absolute; width: 56px; height: 56px; margin: -28px 0 0 -28px; border-radius: 50%; border: 4px solid; opacity: 0; }
`;

const check = `<svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="10" fill="rgba(255,255,255,0.22)"/><path d="M5.8 10.4 L8.8 13.2 L14.3 7.2" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

export const pageBody = (png: Buffer, size: Size = PAGE) => `<img src="${pngDataUri(png)}" width="${size.width}" height="${size.height}" alt="" />`;

const tabRow = (tab: TabRow) =>
  `<div class="tab${tab.active ? ' active' : ''}" data-tab="${escapeHtml(tab.id)}"><i style="background: ${colorOf(tab.color)}">${escapeHtml([...tab.title][0] ?? '')}</i><b>${escapeHtml(tab.title)}</b></div>`;

export function tabsBody(sections: TabSection[], page: string) {
  const items = sections.map((section) => {
    const rows = section.tabs.map(tabRow).join('');
    if (!section.title) return `<div class="section">${rows}</div>`;
    const background = `style="background: ${colorOf(section.color ?? 'grey')}"`;
    return `<div class="section grouped"><u ${background}></u><span class="chip" ${background}>${escapeHtml(section.title)}</span>${rows}</div>`;
  });
  return `<div class="tabs" data-fit>${items.join('')}</div>${page}`;
}

const visible = <T extends { step: number }>(items: T[], last: number) => items.filter((item) => item.step <= last);

export function shownStage(stage: Stage, animated: boolean): Stage {
  const last = (animated ? undefined : stage.stillStep) ?? Infinity;
  return {
    ...stage,
    messages: stage.messages.filter((_, step) => step <= last),
    window: { states: visible([...stage.window.states].sort((a, b) => a.step - b.step), last) },
    pointers: (stage.pointers ?? []).map((pointer) => ({ ...pointer, points: visible(pointer.points, last) })).filter((pointer) => pointer.points.length),
  };
}

function chatHtml(labels: ChatLabels, messages: ChatMessage[]) {
  const items = messages.map((message, step) => {
    if (message.kind === 'tool') {
      return toolHtml(message.name, message.detail, step);
    }
    const who = message.kind === 'user' ? labels.you : labels.agent;
    return `<div class="${message.kind}" data-step="${step}"><div class="who">${escapeHtml(who)}</div><p>${escapeHtml(message.text)}</p></div>`;
  });
  return `<section class="chat" data-fit>${items.join('')}</section>`;
}

export const pointerColor = (who: Pointer['who']) => (who === 'agent' ? AGENT_COLOR : INK);

export const pointerHtml = (who: Pointer['who'], label: string, style: string, attributes = '') =>
  `<div class="pointer" style="${style}" ${attributes}>${arrowSvg(pointerColor(who))}<em style="background: ${pointerColor(who)}">${label}</em></div>`;

function pointersHtml(labels: ChatLabels, pointers: Pointer[], animated: boolean) {
  const drawn = pointers.map((pointer, index) => {
    const rings = pointer.points.map((point, step) => (point.click ? `<div class="ring" data-ring="${index}-${step}" style="left: ${point.x}px; top: ${point.y}px; border-color: ${pointerColor(pointer.who)}"></div>` : ''));
    const { x, y } = pointer.points.at(-1)!;
    return rings.join('') + pointerHtml(pointer.who, escapeHtml(labels[pointer.who]), animated ? '' : `transform: translate(${x}px, ${y}px)`, `data-pointer="${index}"`);
  });
  return `<div class="pointers">${drawn.join('')}</div>`;
}

export const windowHtml = (address: string | undefined, body: string) =>
  `<div class="bar"><i></i><i></i><i></i><span>${escapeHtml(address ?? '')}</span></div><div class="body">${body}</div>`;

const toolHtml = (name: string, detail: string | undefined, step: number) =>
  `<div class="tool" data-step="${step}">${check}<div>${escapeHtml(name)}${detail ? `<small>${escapeHtml(detail)}</small>` : ''}</div></div>`;

const COLUMN_DELAY = 0.45;
const NEXT_PAGE = 2.2;

function columnsHtml(columns: Column[], animated: boolean) {
  const drawn = columns.map((column, order) => {
    const start = order * COLUMN_DELAY;
    const tools = column.tools.map((tool, index) => toolHtml(tool, undefined, start + 0.3 + index * NEXT_PAGE)).join('');
    const pages = (animated ? column.pages : column.pages.slice(order === 1 ? 0 : -1).slice(0, 1)).map(
      ({ address, body }, index) => `<div class="state" ${index ? `data-step="${start + 0.5 + index * NEXT_PAGE}"` : ''}>${windowHtml(address, body)}</div>`,
    );
    return `<div class="column"><div class="lead" data-fit><h2 data-step="${start}"><i></i>${escapeHtml(column.name)}</h2><p data-step="${start}">${escapeHtml(column.task)}</p>${tools}</div><section class="window" data-step="${start + 0.4}">${pages.join('')}</section></div>`;
  });
  return `<div class="columns">${drawn.join('')}</div>`;
}

function sessionHtml(labels: ChatLabels, stage: Stage, animated: boolean) {
  const states = animated ? stage.window.states : stage.window.states.slice(-1);
  const windows = states.map((state) => `<div class="state" data-state="${state.step}">${windowHtml(state.address, state.body)}</div>`).join('');
  return `${chatHtml(labels, stage.messages)}<section class="window" data-arrives>${windows}${pointersHtml(labels, stage.pointers ?? [], animated)}</section>`;
}

export function slideHtml(labels: ChatLabels, slide: Slide, animated = false) {
  const stage = shownStage(slide.stage, animated);
  return `<div class="frame" style="background: ${TONES[slide.tone]}">
      ${markSvg({ className: 'giant' })}
      <header data-shrink><h1>${escapeHtml(slide.caption.headline)}</h1><p class="subline">${escapeHtml(slide.caption.subline)}</p></header>
      <div class="stage">${stage.columns ? columnsHtml(stage.columns, animated) : sessionHtml(labels, stage, animated)}</div>
    </div>`;
}

export function documentHtml(options: { languageTag: string; layout: Layout; content: string; extraStyles?: string }) {
  return `<!doctype html>
<html lang="${options.languageTag}" dir="${textDirection(options.languageTag)}">
  <head><meta charset="utf-8" /><style>${styles(options.layout, options.languageTag)}${options.extraStyles ?? ''}</style></head>
  <body>${options.content}</body>
</html>`;
}
