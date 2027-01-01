import type { LiveInputEvent } from '@anybrowser/protocol';
import { parseKeyCombo } from './keys.ts';

export interface DebuggerCommand {
  method: string;
  params: Record<string, unknown>;
}

const PRESSED_BUTTONS = { left: 1, right: 2, middle: 4 } as const;
const MOUSE_TYPES = { mouse_move: 'mouseMoved', mouse_down: 'mousePressed', mouse_up: 'mouseReleased' } as const;

const MAC_EDITING_COMMANDS: Record<string, string> = {
  'meta+a': 'selectAll',
  'meta+c': 'copy',
  'meta+x': 'cut',
  'meta+z': 'undo',
  'shift+meta+z': 'redo',
  'meta+arrowleft': 'moveToBeginningOfLine',
  'meta+arrowright': 'moveToEndOfLine',
  'meta+arrowup': 'moveToBeginningOfDocument',
  'meta+arrowdown': 'moveToEndOfDocument',
  'meta+backspace': 'deleteToBeginningOfLine',
};

function required<T>(event: LiveInputEvent, name: string, value: T | undefined): T {
  if (value === undefined) throw new Error(`A ${event.type} event needs ${name}.`);
  return value;
}

function keyCommands(combo: string): DebuggerCommand[] {
  const editing = MAC_EDITING_COMMANDS[combo.toLowerCase()];
  const events = parseKeyCombo(combo);
  const main = (events.length - 2) / 2;
  return events.map((event, index) => ({
    method: 'Input.dispatchKeyEvent',
    params: { ...event, ...(editing && index === main && { commands: [editing] }) },
  }));
}

export function commandsFor(event: LiveInputEvent): DebuggerCommand[] {
  if (event.type === 'text') return [{ method: 'Input.insertText', params: { text: required(event, 'text', event.text) } }];
  if (event.type === 'key') return keyCommands(required(event, 'key', event.key));
  const point = { x: required(event, 'x', event.x), y: required(event, 'y', event.y), modifiers: event.modifiers ?? 0 };
  if (event.type === 'wheel') {
    return [{ method: 'Input.dispatchMouseEvent', params: { type: 'mouseWheel', ...point, deltaX: event.deltaX ?? 0, deltaY: event.deltaY ?? 0 } }];
  }
  const button = event.button ?? (event.type === 'mouse_move' ? undefined : 'left');
  const isHeld = button !== undefined && event.type !== 'mouse_up';
  return [
    {
      method: 'Input.dispatchMouseEvent',
      params: { type: MOUSE_TYPES[event.type], ...point, button: button ?? 'none', buttons: isHeld ? PRESSED_BUTTONS[button] : 0, clickCount: event.clickCount ?? (event.type === 'mouse_move' ? 0 : 1) },
    },
  ];
}
