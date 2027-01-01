import { spawn } from 'node:child_process';
import { once } from 'node:events';
import type { Browser } from 'playwright';
import { markSvg } from './art.ts';
import { displayStack, documentHtml, pointerHtml, PRODUCT_NAME, shownStage, slideHtml, TONES, VIDEO_LAYOUT, type ChatLabels, type Slide } from './frame.ts';
import { escapeHtml } from './html.ts';
import { openDocument, overflowingElements, renderStill } from './render.ts';

export const VIDEO = { width: 1920, height: 1080, fps: 30 };
export const THUMBNAIL = { width: 1280, height: 720 };
export const APP_PREVIEW_SECONDS = { min: 15, max: 30 };

const SCALE = VIDEO.width / VIDEO_LAYOUT.width;
const REVEAL = 0.6;
const TITLE_SECONDS = 3.2;
const CLOSING_SECONDS = 4;
const FIRST_STEP = 1.1;
const STEP = 1.15;
const HOLD = 1.9;
const POINTER_DELAY = 0.2;
const STATE_DELAY = 0.45;

export interface VideoScript {
  languageTag: string;
  labels: ChatLabels;
  tagline: string;
  closing: string;
  slides: Slide[];
  minimumSeconds?: number;
}

interface Timing {
  start: number;
  duration: number;
  steps: number[];
  states: Array<{ step: number; at: number }>;
  pointers: Array<Array<{ x: number; y: number; at: number; click: boolean }>>;
}

const titleStyles = (languageTag: string) => `
  .title { position: absolute; inset: 0; overflow: hidden; background: ${TONES.green}; color: #fff; }
  .title .lockup { position: absolute; inset-inline-start: 72px; top: 64px; direction: ltr; display: flex; align-items: center; gap: 16px; font: 700 42px/1 ${displayStack('en')}; letter-spacing: -0.03em; }
  .title .lockup .mark { width: 40px; height: 48px; }
  .title .tagline { position: absolute; inset-inline: 72px; top: 150px; height: 420px; display: flex; flex-direction: column; justify-content: safe center; }
  .title .tagline h1 { font-family: ${displayStack(languageTag)}; font-size: 98px; line-height: 1.06; max-width: 1060px; text-wrap: balance; }
  .title .wordmark { position: absolute; inset-inline: 72px; top: 176px; direction: ltr; display: flex; align-items: center; justify-content: center; gap: 34px; font: 700 168px/1 ${displayStack('en')}; letter-spacing: -0.045em; }
  .title .wordmark .mark { width: 128px; height: 153px; }
  .title .last { position: absolute; inset-inline: 130px; top: 408px; height: 170px; margin: 0; text-align: center; font-size: 32px; line-height: 1.4; text-wrap: balance; }
  .slide { position: absolute; inset: 0; overflow: hidden; }
`;

const TITLE_POINTERS = {
  opening: { agent: { x: 905, y: 560 }, you: { x: 1085, y: 470 } },
  closing: { agent: { x: 1010, y: 350 }, you: { x: 300, y: 340 } },
};

function titlePointers(labels: ChatLabels, card: keyof typeof TITLE_POINTERS, placed: boolean) {
  const { agent, you } = TITLE_POINTERS[card];
  const at = ({ x, y }: { x: number; y: number }) => (placed ? `transform: translate(${x}px, ${y}px)` : '');
  return `<div style="direction: ltr">${pointerHtml('agent', escapeHtml(labels.agent), at(agent), 'data-pointer="0"')}${pointerHtml('you', escapeHtml(labels.you), at(you), 'data-pointer="1"')}</div>`;
}

const openingHtml = (script: VideoScript, placed = false) =>
  `<div class="title">${markSvg({ className: 'giant' })}<div class="lockup">${markSvg()}${PRODUCT_NAME}</div><div class="tagline" data-shrink><h1>${escapeHtml(script.tagline)}</h1></div>${titlePointers(script.labels, 'opening', placed)}</div>`;

const closingHtml = (script: VideoScript) =>
  `<div class="title"><div class="wordmark" data-enter>${markSvg()}${PRODUCT_NAME}</div><p class="last" data-fit data-enter>${escapeHtml(script.closing)}</p>${titlePointers(script.labels, 'closing', false)}</div>`;

const stepTime = (step: number) => FIRST_STEP + step * STEP;

function sceneTiming(slide: Slide) {
  const stage = shownStage(slide.stage, true);
  const count = stage.beats ?? stage.messages.length;
  const states = stage.window.states.slice(1).map(({ step }) => ({ step, at: stepTime(step) + STATE_DELAY }));
  const pointers = (stage.pointers ?? []).map(({ points }) => points.map(({ x, y, step, click }) => ({ x, y, at: stepTime(step) + POINTER_DELAY, click: Boolean(click) })));
  return { duration: stepTime(count - 1) + HOLD, steps: Array.from({ length: count }, (_, step) => stepTime(step)), states, pointers };
}

function titleTiming(card: keyof typeof TITLE_POINTERS, duration: number, arrival: number) {
  const { agent, you } = TITLE_POINTERS[card];
  return { duration, steps: [], states: [], pointers: [[{ ...agent, at: arrival, click: false }], [{ ...you, at: arrival + 0.25, click: false }]] };
}

export function timeline(script: VideoScript): Timing[] {
  const scenes = script.slides.map(sceneTiming);
  const parts = [titleTiming('opening', TITLE_SECONDS, 1.1), ...scenes, titleTiming('closing', CLOSING_SECONDS, 1.5)];
  const missing = Math.max(0, (script.minimumSeconds ?? 0) - parts.reduce((total, part) => total + part.duration, 0));
  for (const scene of scenes) scene.duration += missing / scenes.length;
  let start = 0;
  return parts.map((part) => {
    const timing = { ...part, start };
    start += part.duration;
    return timing;
  });
}

export const videoSeconds = (timings: Timing[]) => {
  const last = timings.at(-1)!;
  return last.start + last.duration;
};

function videoHtml(script: VideoScript) {
  const slides = [openingHtml(script), ...script.slides.map((slide) => slideHtml(script.labels, slide, true)), closingHtml(script)];
  const content = slides.map((slide, index) => `<div class="slide" data-slide="${index}">${slide}</div>`).join('');
  return documentHtml({ languageTag: script.languageTag, layout: VIDEO_LAYOUT, content, extraStyles: `html { zoom: ${SCALE}; } ${titleStyles(script.languageTag)}` });
}

function animate({ timings, reveal, firstStep, step }: { timings: Timing[]; reveal: number; firstStep: number; step: number }) {
  const ms = (seconds: number) => Math.round(seconds * 1000);
  const settle = 'cubic-bezier(0.2, 0.8, 0.2, 1)';
  const glide = 'cubic-bezier(0.6, 0, 0.2, 1)';
  const zoom = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
  const play = (element: Element | null, keyframes: Keyframe[], at: number, seconds: number, easing = settle) =>
    element?.animate(keyframes, { delay: ms(at), duration: ms(seconds), fill: 'both', easing });
  const enter = (element: Element | null, at: number, rise = 22, seconds = 0.5) =>
    play(element, [{ opacity: 0, transform: `translateY(${rise}px)` }, { opacity: 1, transform: 'none' }], at, seconds);

  const switchState = (from: Element, to: Element, at: number) => {
    const rowsIn = (state: Element) => new Map([...state.querySelectorAll<HTMLElement>('[data-tab]')].map((row) => [row.dataset.tab!, row]));
    const before = rowsIn(from);
    const after = rowsIn(to);
    const rearranged = [...after.keys()].join() !== [...before.keys()].join() || to.querySelector('.chip') !== null;
    if (!rearranged) {
      play(to, [{ opacity: 0 }, { opacity: 1 }], at, 0.25, 'linear');
      return;
    }
    play(to, [{ opacity: 0 }, { opacity: 1 }], at, 0.001, 'linear');
    const list = to.querySelector<HTMLElement>('.tabs')!;
    const listTop = list.getBoundingClientRect().top;
    for (const [id, row] of after) {
      const old = before.get(id);
      const box = row.getBoundingClientRect();
      const previous = old?.getBoundingClientRect();
      if (previous) play(row, [{ transform: `translate(${(previous.left - box.left) / zoom}px, ${(previous.top - box.top) / zoom}px)` }, { transform: 'none' }], at, 0.75, glide);
      else enter(row, at + 0.15, 14, 0.4);
    }
    for (const [id, row] of before) {
      if (after.has(id)) continue;
      const ghost = row.cloneNode(true) as HTMLElement;
      list.style.position = 'relative';
      Object.assign(ghost.style, { position: 'absolute', left: '12px', right: '12px', top: `${(row.getBoundingClientRect().top - listTop) / zoom}px` });
      list.append(ghost);
      play(ghost, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateX(-40px)' }], at, 0.35);
    }
    to.querySelectorAll('.chip, .section.grouped u').forEach((element) => play(element, [{ opacity: 0, transform: 'scale(0.7)' }, { opacity: 1, transform: 'none' }], at + 0.4, 0.4));
  };

  timings.forEach((timing, index) => {
    const slide = document.querySelector(`[data-slide="${index}"]`)!;
    const { start } = timing;
    if (index > 0) play(slide, [{ clipPath: 'inset(100% 0 0 0 round 60px 60px 0 0)' }, { clipPath: 'inset(0 0 0 0 round 0 0 0 0)' }], start, reveal, glide);
    slide.querySelectorAll('[data-enter]').forEach((element, order) => enter(element, start + 0.4 + order * 0.2, 30, 0.6));
    enter(slide.querySelector('header h1'), start + 0.25);
    enter(slide.querySelector('header .subline'), start + 0.37);
    enter(slide.querySelector('[data-arrives]'), start + 0.3, 90, 0.7);
    slide.querySelectorAll<HTMLElement>('.stage [data-step]').forEach((element) => {
      const at = start + firstStep + Number(element.dataset.step) * step;
      if (element.matches('.window')) enter(element, at, 90, 0.7);
      else if (element.matches('.state')) play(element, [{ opacity: 0 }, { opacity: 1 }], at, 0.25, 'linear');
      else enter(element, at, 14, 0.4);
    });

    const states = [...slide.querySelectorAll('[data-state]')];
    timing.states.forEach((state, order) => switchState(states[order]!, states[order + 1]!, start + state.at));

    timing.pointers.forEach((points, pointer) => {
      const element = slide.querySelector(`[data-pointer="${pointer}"]`);
      const place = ({ x, y }: { x: number; y: number }) => `translate(${x}px, ${y}px)`;
      const travel = 0.75;
      const first = points[0]!;
      const begin = first.at - travel;
      const span = timing.duration - begin;
      const at = (time: number) => Math.min(1, Math.max(0, (time - begin) / span));
      const keyframes: Keyframe[] = [
        { transform: place({ x: first.x + 130, y: first.y + 190 }), opacity: 0, offset: 0, easing: settle },
        { transform: place({ x: first.x + 40, y: first.y + 58 }), opacity: 1, offset: at(begin + travel * 0.35), easing: settle },
      ];
      points.forEach((point, order) => {
        keyframes.push({ transform: place(point), opacity: 1, offset: at(point.at), easing: 'linear' });
        const next = points[order + 1];
        if (next) keyframes.push({ transform: place(point), opacity: 1, offset: at(Math.max(point.at, next.at - 0.6)), easing: glide });
        if (point.click) {
          play(
            slide.querySelector(`[data-ring="${pointer}-${order}"]`),
            [{ opacity: 0.95, transform: 'scale(0.25)' }, { opacity: 0, transform: 'scale(1.25)' }],
            start + point.at,
            0.55,
          );
        }
      });
      keyframes.push({ transform: place(points.at(-1)!), opacity: 1, offset: 1 });
      element?.animate(keyframes, { delay: ms(start + begin), duration: ms(span), fill: 'both' });
    });
  });
  for (const ring of document.querySelectorAll<HTMLElement>('.ring')) {
    for (const animation of ring.getAnimations()) (animation.effect as KeyframeEffect).updateTiming({ fill: 'forwards' });
  }
  for (const animation of document.getAnimations()) animation.pause();
}

function seek(milliseconds: number) {
  const animations = document.getAnimations();
  for (const animation of animations) animation.currentTime = milliseconds;
  return animations
    .map((animation) => {
      const target = (animation.effect as KeyframeEffect | null)?.target;
      if (!target) return '-';
      const style = getComputedStyle(target);
      return `${style.opacity}/${style.transform}/${style.clipPath}`;
    })
    .join(',');
}

function startEncoder(file: string) {
  const encoder = spawn(
    'ffmpeg',
    [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'image2pipe', '-framerate', String(VIDEO.fps), '-c:v', 'png', '-i', '-',
      '-f', 'lavfi', '-i', 'anullsrc=channel_layout=stereo:sample_rate=48000',
      '-map', '0:v', '-map', '1:a', '-shortest',
      '-c:v', 'libx264', '-profile:v', 'high', '-pix_fmt', 'yuv420p', '-preset', 'slow', '-crf', '16', '-r', String(VIDEO.fps),
      '-c:a', 'aac', '-b:a', '256k',
      '-movflags', '+faststart',
      file,
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  const exited = new Promise<void>((done, fail) => {
    encoder.once('error', (error) => fail(new Error(`Could not start ffmpeg: ${error.message}. Install ffmpeg with libx264 and try again.`)));
    encoder.once('close', (code) => (code === 0 ? done() : fail(new Error(`ffmpeg exited with code ${code}`))));
  });
  exited.catch(() => undefined);
  encoder.stdin.on('error', () => undefined);
  return {
    async write(frame: Buffer) {
      if (!encoder.stdin.write(frame)) await Promise.race([once(encoder.stdin, 'drain'), exited]);
    },
    async finish() {
      encoder.stdin.end();
      await exited;
    },
    abort() {
      encoder.kill();
    },
  };
}

export async function renderVideo(browser: Browser, script: VideoScript, file: string) {
  const timings = timeline(script);
  const seconds = videoSeconds(timings);
  const { page, close } = await openDocument(browser, { html: videoHtml(script), size: VIDEO, languageTag: script.languageTag });
  try {
    const overflowing = await overflowingElements(page);
    await page.evaluate(animate, { timings, reveal: REVEAL, firstStep: FIRST_STEP, step: STEP });
    const cdp = await page.context().newCDPSession(page);
    const encoder = startEncoder(file);
    try {
      let signature = '';
      let frame: Buffer = Buffer.alloc(0);
      for (let index = 0; index < Math.round(seconds * VIDEO.fps); index += 1) {
        const next = await page.evaluate(seek, (index * 1000) / VIDEO.fps);
        if (next !== signature) {
          const { data } = await cdp.send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true });
          frame = Buffer.from(data, 'base64');
          signature = next;
        }
        await encoder.write(frame);
      }
      await encoder.finish();
    } catch (error) {
      encoder.abort();
      throw error;
    }
    return { seconds, overflowing };
  } finally {
    await close();
  }
}

export function renderThumbnail(browser: Browser, script: VideoScript, file: string) {
  const html = documentHtml({ languageTag: script.languageTag, layout: VIDEO_LAYOUT, content: openingHtml(script, true), extraStyles: titleStyles(script.languageTag) });
  return renderStill(browser, { html, size: THUMBNAIL, languageTag: script.languageTag, file });
}
