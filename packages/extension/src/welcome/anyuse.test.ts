import { expect, it } from 'vitest';
import { describeAnyuse } from './anyuse.ts';

it.each([
  [{ state: 'off' } as const, ''],
  [{ state: 'pairing' } as const, ''],
  [{ state: 'connecting', name: 'Work' } as const, 'Connecting to anyuse…'],
  [{ state: 'connected', name: 'Work' } as const, 'Connected to anyuse as Work'],
  [{ state: 'off', problem: 'removed' } as const, 'This browser was removed from your anyuse account.'],
  [{ state: 'off', problem: 'outdated' } as const, 'Update your browser and this extension to connect to anyuse.'],
])('describes %j', (status, text) => {
  expect(describeAnyuse(status)).toBe(text);
});
