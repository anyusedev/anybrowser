import type { LiveInputEvent } from '@anybrowser/protocol';

const NAMED_KEYS = new Set([
  'Enter', 'Tab', 'Backspace', 'Delete', 'Escape', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown',
  ...Array.from({ length: 12 }, (_, index) => `F${index + 1}`),
]);
const BUTTONS = ['left', 'middle', 'right'] as const;
const DOUBLE_CLICK_MS = 500;
const DOUBLE_CLICK_DISTANCE = 6;

type Modifiers = Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'metaKey' | 'shiftKey'>;

const modifierBits = ({ altKey, ctrlKey, metaKey, shiftKey }: Modifiers) => (altKey ? 1 : 0) | (ctrlKey ? 2 : 0) | (metaKey ? 4 : 0) | (shiftKey ? 8 : 0);

export function keyComboOf(event: Modifiers & Pick<KeyboardEvent, 'key' | 'isComposing'>): string | undefined {
  if (event.isComposing) return undefined;
  const { key, altKey, ctrlKey, metaKey, shiftKey } = event;
  const isNamed = NAMED_KEYS.has(key);
  const isShortcut = key.length === 1 && ctrlKey !== metaKey && !(ctrlKey && altKey);
  const isPaste = isShortcut && key.toLowerCase() === 'v';
  if (isPaste || (!isNamed && !isShortcut)) return undefined;
  const held = [shiftKey && 'Shift', ctrlKey && 'Control', metaKey && 'Meta', altKey && 'Alt'].filter(Boolean);
  return [...held, isNamed ? key : key.toLowerCase()].join('+');
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface PointerPosition {
  clientX: number;
  clientY: number;
}

export function pagePoint({ clientX, clientY }: PointerPosition, box: Box, page: { width: number; height: number }) {
  const within = (value: number, limit: number) => Math.round(Math.min(Math.max(value, 0), limit - 1) * 10) / 10;
  return {
    x: within(((clientX - box.left) / box.width) * page.width, page.width),
    y: within(((clientY - box.top) / box.height) * page.height, page.height),
  };
}

export class Clicks {
  private last = { at: 0, x: 0, y: 0, count: 0 };

  press(at: number, x: number, y: number): number {
    const near = Math.hypot(x - this.last.x, y - this.last.y) <= DOUBLE_CLICK_DISTANCE;
    const count = near && at - this.last.at <= DOUBLE_CLICK_MS ? (this.last.count % 3) + 1 : 1;
    this.last = { at, x, y, count };
    return count;
  }

  get count() {
    return this.last.count;
  }
}

export const buttonOf = (button: number) => BUTTONS[button];

export function mouseEvent(type: 'mouse_move' | 'mouse_down' | 'mouse_up', point: { x: number; y: number }, event: Modifiers, button?: LiveInputEvent['button'], clickCount?: number): LiveInputEvent {
  const modifiers = modifierBits(event);
  return { type, ...point, ...(button && { button }), ...(clickCount !== undefined && { clickCount }), ...(modifiers > 0 && { modifiers }) };
}

export function wheelEvent(point: { x: number; y: number }, event: Modifiers & Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode'>): LiveInputEvent {
  const unit = event.deltaMode === 0 ? 1 : 40;
  const modifiers = modifierBits(event);
  return { type: 'wheel', ...point, deltaX: event.deltaX * unit, deltaY: event.deltaY * unit, ...(modifiers > 0 && { modifiers }) };
}

const sameModifiers = (a: LiveInputEvent, b: LiveInputEvent) => (a.modifiers ?? 0) === (b.modifiers ?? 0);

export function appended(queue: LiveInputEvent[], event: LiveInputEvent): LiveInputEvent[] {
  const last = queue.at(-1);
  if (last?.type !== event.type) return [...queue, event];
  const earlier = queue.slice(0, -1);
  if (event.type === 'mouse_move') return [...earlier, event];
  if (event.type === 'text') return [...earlier, { ...event, text: `${last.text}${event.text}` }];
  if (event.type === 'wheel' && sameModifiers(last, event)) {
    return [...earlier, { ...event, deltaX: (last.deltaX ?? 0) + (event.deltaX ?? 0), deltaY: (last.deltaY ?? 0) + (event.deltaY ?? 0) }];
  }
  return [...queue, event];
}
