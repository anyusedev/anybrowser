import { describe, expect, it } from 'vitest';
import { shownStage, type ChatMessage, type Slide, type Stage } from './frame.ts';
import { APP_PREVIEW_SECONDS, timeline, videoSeconds, type VideoScript } from './video.ts';

const chatSlide = (count: number, stateSteps: number[], extra: Partial<Stage> = {}): Slide => ({
  tone: 'indigo',
  caption: { headline: 'Headline', subline: 'Subline' },
  stage: {
    messages: Array.from({ length: count }, (_, index): ChatMessage => ({ kind: 'tool', name: `tool_${index}` })),
    window: { states: stateSteps.map((step) => ({ step, body: '' })) },
    ...extra,
  },
});

const script = (slides: Slide[]): VideoScript => ({ languageTag: 'en', labels: { you: 'You', agent: 'Agent' }, tagline: 'Tagline', closing: 'Closing line', slides });

describe('promo video timeline', () => {
  it('plays the title cards and slides one after another', () => {
    const timings = timeline(script([chatSlide(0, [0]), chatSlide(4, [0, 2])]));
    expect(timings).toHaveLength(4);
    timings.slice(1).forEach((timing, index) => expect(timing.start).toBeCloseTo(timings[index]!.start + timings[index]!.duration));
  });

  it('shows each message after the previous one and each window state after its message', () => {
    const [, slide] = timeline(script([chatSlide(4, [0, 2, 3])]));
    expect(slide!.steps).toEqual([...slide!.steps].sort((a, b) => a - b));
    expect(new Set(slide!.steps).size).toBe(4);
    expect(slide!.states.map((state) => state.step)).toEqual([2, 3]);
    slide!.states.forEach((state) => expect(state.at).toBeGreaterThan(slide!.steps[state.step]!));
    expect(slide!.duration).toBeGreaterThan(slide!.steps.at(-1)!);
  });

  it('moves the pointer to a click before the window shows the result', () => {
    const [, slide] = timeline(script([chatSlide(3, [0, 2], { pointers: [{ who: 'agent', points: [{ step: 2, x: 10, y: 20, click: true }] }] })]));
    expect(slide!.pointers[0]![0]!.at).toBeGreaterThan(slide!.steps[2]!);
    expect(slide!.pointers[0]![0]!.at).toBeLessThan(slide!.states[0]!.at);
  });

  it('lengthens a short video to the minimum an App Store preview needs', () => {
    const short = script([chatSlide(4, [0, 2])]);
    expect(videoSeconds(timeline(short))).toBeLessThan(APP_PREVIEW_SECONDS.min);
    expect(videoSeconds(timeline({ ...short, minimumSeconds: APP_PREVIEW_SECONDS.min + 1 }))).toBeCloseTo(APP_PREVIEW_SECONDS.min + 1);
  });
});

describe('the part of a scene that is shown', () => {
  const pointers: Stage['pointers'] = [{ who: 'you', points: [{ step: 1.5, x: 1, y: 1 }] }, { who: 'agent', points: [{ step: 2, x: 2, y: 2 }] }];

  it('stops a screenshot at its still step', () => {
    const shown = shownStage(chatSlide(4, [0, 1, 2], { stillStep: 1.5, pointers }).stage, false);
    expect(shown.messages).toHaveLength(2);
    expect(shown.window.states.map((state) => state.step)).toEqual([0, 1]);
    expect(shown.pointers!.map((pointer) => pointer.who)).toEqual(['you']);
  });

  it('plays the whole scene in a video', () => {
    const shown = shownStage(chatSlide(4, [0, 1, 2], { stillStep: 1.5, pointers }).stage, true);
    expect(shown.messages).toHaveLength(4);
    expect(shown.window.states).toHaveLength(3);
    expect(shown.pointers).toHaveLength(2);
  });
});
