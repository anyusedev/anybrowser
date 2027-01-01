import { describe, expect, it } from 'vitest';
import { supportedReleases, zipAssetName } from './releases.ts';

describe('supportedReleases', () => {
  it('picks the three releases before the next one', () => {
    expect(supportedReleases(['0.9.0', '0.7.0', '0.10.0', '0.8.0'], '0.11.0')).toEqual(['0.10.0', '0.9.0', '0.8.0']);
  });

  it('also picks releases the other side has already made', () => {
    expect(supportedReleases(['0.7.0', '0.8.0', '0.9.0', '0.10.0', '0.11.0'], '0.10.0')).toEqual(['0.11.0', '0.10.0', '0.9.0', '0.8.0', '0.7.0']);
  });

  it('does not reach back before the first supported release', () => {
    expect(supportedReleases(['0.5.0', '0.6.0', '0.7.0', '0.8.0'], '0.9.0')).toEqual(['0.8.0', '0.7.0']);
  });

  it('compares numbers rather than text', () => {
    expect(supportedReleases(['0.9.0', '0.10.0'], '0.11.0', 1)).toEqual(['0.10.0']);
  });

  it('leaves out placeholders and prereleases', () => {
    expect(supportedReleases(['0.0.0-stage', '0.7.0', '0.8.0-beta.1'], '0.8.0')).toEqual(['0.7.0']);
  });
});

describe('zipAssetName', () => {
  it('matches the extension zip under its current and former name, and not the Firefox package', () => {
    const names = ['anybrowser-0.8.0.zip', 'agent-browser-bridge-0.8.0.zip', 'anybrowser-firefox-0.8.0.zip', 'anybrowser-0.8.00.zip'];
    expect(names.filter((name) => zipAssetName('0.8.0').test(name))).toEqual(['anybrowser-0.8.0.zip', 'agent-browser-bridge-0.8.0.zip']);
  });
});
