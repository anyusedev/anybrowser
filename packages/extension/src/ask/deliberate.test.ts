import { describe, expect, it } from 'vitest';
import { DELIBERATE_AFTER_MS, DeliberateInput, pointerKind } from './deliberate.ts';

function setup() {
  let time = 1_000;
  const input = new DeliberateInput(() => time);
  return { input, pass: (ms: number) => void (time += ms) };
}

describe('DeliberateInput', () => {
  it('ignores every kind of input in the first moment after the question appears', () => {
    const { input, pass } = setup();
    input.pointerSeen();
    pass(DELIBERATE_AFTER_MS - 1);
    for (const kind of ['mouse', 'touch', 'keyboard'] as const) expect(input.accepts(kind)).toBe(false);
    pass(1);
    for (const kind of ['mouse', 'touch', 'keyboard'] as const) expect(input.accepts(kind)).toBe(true);
  });

  it('ignores a click when a window that covered the question has just gone', () => {
    const { input, pass } = setup();
    input.pointerSeen();
    pass(5_000);
    input.pointerLeft();
    expect(input.accepts('mouse')).toBe(false);
    input.pointerSeen();
    expect(input.accepts('mouse')).toBe(false);
    pass(DELIBERATE_AFTER_MS);
    input.pointerSeen();
    expect(input.accepts('mouse')).toBe(true);
  });

  it('ignores a key that was meant for the window that had the focus before', () => {
    const { input, pass } = setup();
    pass(5_000);
    input.focused();
    expect(input.accepts('keyboard')).toBe(false);
    pass(DELIBERATE_AFTER_MS);
    expect(input.accepts('keyboard')).toBe(true);
  });
});

describe('pointerKind', () => {
  it('treats a click without a pointer as the keyboard', () => {
    expect(['', undefined, 'mouse', 'touch', 'pen'].map(pointerKind)).toEqual(['keyboard', 'keyboard', 'mouse', 'touch', 'touch']);
  });
});
