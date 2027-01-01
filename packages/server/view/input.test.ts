import { describe, expect, it } from 'vitest';
import { appended, Clicks, keyComboOf, mouseEvent, pagePoint, wheelEvent } from './input.ts';

const held = (keys: Partial<Record<'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey', boolean>> = {}) => ({ altKey: false, ctrlKey: false, metaKey: false, shiftKey: false, ...keys });
const combo = (key: string, keys = {}, isComposing = false) => keyComboOf({ key, isComposing, ...held(keys) });

describe('keys', () => {
  it('sends named keys and shortcuts, and leaves characters to the text field', () => {
    expect(combo('Enter')).toBe('Enter');
    expect(combo('ArrowLeft', { shiftKey: true })).toBe('Shift+ArrowLeft');
    expect(combo('A', { shiftKey: true, metaKey: true })).toBe('Shift+Meta+a');
    expect(combo('a')).toBeUndefined();
    expect(combo('Shift', { shiftKey: true })).toBeUndefined();
  });

  it('leaves pasting, composing and AltGr characters to the text field', () => {
    expect(combo('v', { metaKey: true })).toBeUndefined();
    expect(combo('V', { ctrlKey: true, shiftKey: true })).toBeUndefined();
    expect(combo('Enter', {}, true)).toBeUndefined();
    expect(combo('@', { ctrlKey: true, altKey: true })).toBeUndefined();
  });
});

describe('the pointer', () => {
  it('maps the picture to the page and stays inside it', () => {
    const box = { left: 10, top: 20, width: 500, height: 250 };
    expect(pagePoint({ clientX: 260, clientY: 145 }, box, { width: 1000, height: 500 })).toEqual({ x: 500, y: 250 });
    expect(pagePoint({ clientX: 900, clientY: 0 }, box, { width: 1000, height: 500 })).toEqual({ x: 999, y: 0 });
  });

  it('counts clicks that follow each other closely', () => {
    const clicks = new Clicks();
    expect([clicks.press(1_000, 5, 5), clicks.press(1_200, 6, 5), clicks.press(1_300, 60, 5), clicks.press(2_500, 60, 5)]).toEqual([1, 2, 1, 1]);
  });

  it('carries the button and held keys', () => {
    expect(mouseEvent('mouse_down', { x: 1, y: 2 }, held({ shiftKey: true }), 'left', 2)).toEqual({ type: 'mouse_down', x: 1, y: 2, button: 'left', clickCount: 2, modifiers: 8 });
    expect(wheelEvent({ x: 1, y: 2 }, { ...held(), deltaX: 0, deltaY: 2, deltaMode: 1 })).toEqual({ type: 'wheel', x: 1, y: 2, deltaX: 0, deltaY: 80 });
  });
});

describe('the queue', () => {
  it('joins moves, scrolling and text while an earlier batch is on its way', () => {
    const queue = [
      { type: 'mouse_move', x: 1, y: 1 },
      { type: 'mouse_move', x: 2, y: 2 },
      { type: 'wheel', x: 2, y: 2, deltaX: 0, deltaY: 10 },
      { type: 'wheel', x: 2, y: 2, deltaX: 0, deltaY: 15 },
      { type: 'text', text: 'a' },
      { type: 'text', text: 'b' },
      { type: 'key', key: 'Enter' },
      { type: 'key', key: 'Enter' },
    ] as const;
    expect(queue.reduce<Parameters<typeof appended>[0]>(appended, [])).toEqual([
      { type: 'mouse_move', x: 2, y: 2 },
      { type: 'wheel', x: 2, y: 2, deltaX: 0, deltaY: 25 },
      { type: 'text', text: 'ab' },
      { type: 'key', key: 'Enter' },
      { type: 'key', key: 'Enter' },
    ]);
  });
});
