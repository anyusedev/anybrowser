import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SAFARI_DESCRIPTION_MAX_LENGTH, safariManifest } from './safariManifest.ts';

describe('safariManifest', () => {
  it('runs the background service worker as a non-persistent background page', () => {
    const manifest = JSON.parse(readFileSync(new URL('../public/manifest.json', import.meta.url), 'utf-8'));

    const { background, permissions, host_permissions, description, ...rest } = safariManifest(manifest);

    expect(background).toEqual({ scripts: ['background.js'], persistent: false });
    expect(permissions).toEqual([...manifest.permissions, 'scripting']);
    expect(host_permissions).toEqual(['<all_urls>']);
    expect({ ...rest, description: manifest.description, background: manifest.background, permissions: manifest.permissions }).toEqual(manifest);
  });

  it('adds scripting once, so Safari can show questions in pages without the debugger', () => {
    const safari = safariManifest({ background: { service_worker: 'background.js' }, permissions: ['tabs', 'scripting'] });

    expect(safari.permissions).toEqual(['tabs', 'scripting']);
  });

  it('has a description within the App Store limit in every language', () => {
    const locales = new URL('../public/_locales/', import.meta.url);
    const key = safariManifest({ background: { service_worker: 'background.js' } }).description.replace(/^__MSG_(.+)__$/, '$1');

    for (const locale of readdirSync(locales)) {
      const { message } = JSON.parse(readFileSync(new URL(`${locale}/messages.json`, locales), 'utf-8'))[key];
      expect(message, locale).not.toBe('');
      expect(message.length, locale).toBeLessThanOrEqual(SAFARI_DESCRIPTION_MAX_LENGTH);
    }
  });

  it('refuses a module background script', () => {
    expect(() => safariManifest({ background: { service_worker: 'background.js', type: 'module' } })).toThrow(/classic scripts/);
  });
});
