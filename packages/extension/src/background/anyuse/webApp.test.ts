import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANYUSE_APP_ORIGIN, ANYUSE_ASK_INSTALLED, isAnyuseAppAsking } from './webApp.ts';

const question = { type: ANYUSE_ASK_INSTALLED };

describe('the question from the anyuse web app', () => {
  it('can come only from the anyuse web app, by the manifest and by the handler', () => {
    const manifest = JSON.parse(readFileSync(new URL('../../../public/manifest.json', import.meta.url), 'utf-8'));
    expect(manifest.externally_connectable).toEqual({ matches: [`${ANYUSE_APP_ORIGIN}/*`] });
    expect(isAnyuseAppAsking(question, { origin: ANYUSE_APP_ORIGIN })).toBe(true);
  });

  it.each([
    { origin: 'https://anyuse.dev' },
    { origin: 'http://app.anyuse.dev' },
    { origin: 'https://app.anyuse.dev.example.com' },
    { origin: 'null' },
    { origin: undefined },
    { origin: ANYUSE_APP_ORIGIN, id: 'another-extension' },
  ])('is refused from $origin $id', (sender) => {
    expect(isAnyuseAppAsking(question, sender)).toBe(false);
  });

  it.each([undefined, null, 'ANYBROWSER_INSTALLED', {}, { type: 'ANYUSE_CONNECT' }])('is not %j', (message) => {
    expect(isAnyuseAppAsking(message, { origin: ANYUSE_APP_ORIGIN })).toBe(false);
  });
});
