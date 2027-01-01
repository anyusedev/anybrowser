import { describe, expect, it } from 'vitest';
import { commandsFor } from './liveInput.ts';

describe('input from the live view', () => {
  it('presses, drags and releases the mouse', () => {
    expect(commandsFor({ type: 'mouse_down', x: 1, y: 2, button: 'right', clickCount: 2, modifiers: 8 })).toEqual([
      { method: 'Input.dispatchMouseEvent', params: { type: 'mousePressed', x: 1, y: 2, modifiers: 8, button: 'right', buttons: 2, clickCount: 2 } },
    ]);
    expect(commandsFor({ type: 'mouse_move', x: 3, y: 4, button: 'left' })[0]!.params).toEqual({ type: 'mouseMoved', x: 3, y: 4, modifiers: 0, button: 'left', buttons: 1, clickCount: 0 });
    expect(commandsFor({ type: 'mouse_move', x: 3, y: 4 })[0]!.params).toMatchObject({ button: 'none', buttons: 0 });
    expect(commandsFor({ type: 'mouse_up', x: 3, y: 4, button: 'left' })[0]!.params).toMatchObject({ type: 'mouseReleased', button: 'left', buttons: 0, clickCount: 1 });
  });

  it('scrolls', () => {
    expect(commandsFor({ type: 'wheel', x: 1, y: 2, deltaY: 40 })[0]!.params).toEqual({ type: 'mouseWheel', x: 1, y: 2, modifiers: 0, deltaX: 0, deltaY: 40 });
  });

  it('types text and presses keys', () => {
    expect(commandsFor({ type: 'text', text: 'Hé' })).toEqual([{ method: 'Input.insertText', params: { text: 'Hé' } }]);
    expect(commandsFor({ type: 'key', key: 'Enter' }).map(({ params }) => [params.type, params.key])).toEqual([['keyDown', 'Enter'], ['keyUp', 'Enter']]);
  });

  it('runs the editing command of a Mac shortcut, once', () => {
    const commands = (key: string) => commandsFor({ type: 'key', key }).filter(({ params }) => 'commands' in params).map(({ params }) => [params.type, params.key, params.commands]);
    expect(commands('Meta+a')).toEqual([['rawKeyDown', 'a', ['selectAll']]]);
    expect(commands('Shift+Meta+z')).toEqual([['rawKeyDown', 'Z', ['redo']]]);
    expect(commands('Control+a')).toEqual([]);
  });

  it('refuses an event without what it needs', () => {
    expect(() => commandsFor({ type: 'mouse_down', x: 1 })).toThrow('A mouse_down event needs y.');
    expect(() => commandsFor({ type: 'key' })).toThrow('A key event needs key.');
  });
});
