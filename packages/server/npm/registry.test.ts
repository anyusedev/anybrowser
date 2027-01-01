import { describe, expect, it } from 'vitest';
import { planRelease } from './registry.ts';

const PROGRAMS = ['tool-linux-x64', 'tool-darwin-arm64'];
const ENTRIES = ['tool', 'former-tool'];
const plan = (published: Record<string, string[]>) => planRelease('2.0.0', PROGRAMS, ENTRIES, async (name) => published[name]);

describe('what a release publishes', () => {
  it('is every package, programs first', async () => {
    const published = { 'tool-linux-x64': ['0.0.0'], 'tool-darwin-arm64': ['0.0.0'], tool: ['1.0.0'], 'former-tool': ['1.0.0'] };
    expect(await plan(published)).toEqual({ publish: [...PROGRAMS, ...ENTRIES], unknownPrograms: [] });
  });

  it('is only what an interrupted release left out', async () => {
    const published = { 'tool-linux-x64': ['2.0.0'], 'tool-darwin-arm64': ['2.0.0'], tool: ['1.0.0', '2.0.0'], 'former-tool': ['1.0.0'] };
    expect((await plan(published)).publish).toEqual(['former-tool']);
  });

  it('leaves out programs whose names are not on npm', async () => {
    const published = { 'tool-linux-x64': ['0.0.0'], tool: ['1.0.0'], 'former-tool': ['1.0.0'] };
    expect(await plan(published)).toEqual({ publish: ['tool-linux-x64', ...ENTRIES], unknownPrograms: ['tool-darwin-arm64'] });
  });

  it('is refused when the version is out under every name', async () => {
    await expect(plan({ tool: ['2.0.0'], 'former-tool': ['2.0.0'] })).rejects.toThrow('Version 2.0.0 is already on npm');
  });
});
