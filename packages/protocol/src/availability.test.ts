import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { servicesFor } from './api.ts';
import { gapsOf, unsupportedArguments } from './availability.ts';
import type { Browser } from './browsers.ts';
import { withLifecycle } from './testLifecycle.ts';

const TABS = 'anybrowser.browser.v1.TabsService';
const PLAN = 'anybrowser.browser.v1.PlanService';

const extension = (extensionVersion: string, browser: Browser = 'chrome', services?: string[]) => ({ browser, extensionVersion, ...(services && { services }) });

let restore: () => void;
beforeEach(() => {
  restore = withLifecycle({
    [`${TABS}/Discard`]: { since: '1.2.0' },
    [`${TABS}/Duplicate`]: { removedIn: '1.5.0' },
    [`${TABS}/List discarded`]: { since: '1.2.0' },
    [`${TABS}/List audible`]: { removedIn: '1.5.0' },
    [`${TABS}/Group color ORANGE`]: { since: '1.2.0' },
    'anybrowser.browser.v1.AskService/Show': { since: '1.2.0' },
  });
});
afterEach(() => restore());

describe('gapsOf', () => {
  it('finds nothing missing in a release that has everything', () => {
    expect(gapsOf(extension('1.2.0'))).toEqual({ missingTools: [], missingArguments: [] });
  });

  it('names the tools and arguments that came after the extension', () => {
    expect(gapsOf(extension('1.1.9'))).toEqual({ missingTools: ['chrome_tabs_discard', 'browser_ask_user'], missingArguments: ['chrome_tabs_list.discarded'] });
  });

  it('names the tools and arguments that the extension no longer has', () => {
    expect(gapsOf(extension('1.5.0'))).toEqual({ missingTools: ['chrome_tabs_duplicate'], missingArguments: ['chrome_tabs_list.audible'] });
  });

  it('names only what the browser offers', () => {
    expect(gapsOf(extension('1.1.0', 'safari'))).toEqual({ missingTools: ['browser_ask_user'], missingArguments: [] });
    expect(gapsOf(extension('1.1.0', 'firefox')).missingTools).toEqual(['firefox_tabs_discard', 'browser_ask_user']);
    expect(gapsOf({ browser: 'opera', extensionVersion: '1.0.0' })).toEqual({ missingTools: [], missingArguments: [] });
  });

  it('counts the services that the first typed release brought as present in the JSON extension before it', () => {
    expect(gapsOf(extension('0.7.0')).missingTools).toEqual(gapsOf(extension('1.1.0')).missingTools);
  });

  it('names the chat buttons, but not what the server itself adds to a chat message', () => {
    restore();
    restore = withLifecycle({
      'anybrowser.browser.v1.ChatService/Send buttons': { since: '1.2.0' },
      'anybrowser.browser.v1.ChatService/Send after': { since: '1.2.0' },
    });
    expect(gapsOf(extension('1.1.0')).missingArguments).toEqual(['browser_chat_send.buttons']);
    expect(gapsOf(extension('1.1.0', 'firefox')).missingArguments).toEqual([]);
  });

  it('believes the services the extension lists', () => {
    const services = servicesFor('chrome').filter((name) => name !== PLAN);
    expect(gapsOf(extension('1.2.0', 'chrome', services)).missingTools).toEqual(['chrome_plan_apply', 'chrome_plan_undo']);
  });

  it('assumes nothing about a version it cannot read', () => {
    expect(gapsOf(extension('next'))).toEqual({ missingTools: [], missingArguments: [] });
  });
});

describe('unsupportedArguments', () => {
  it('finds arguments that were given and that the extension does not have', () => {
    expect(unsupportedArguments(extension('1.1.0'), 'tabs.list', { discarded: false, pinned: true })).toEqual(['discarded']);
    expect(unsupportedArguments(extension('1.5.0'), 'tabs.list', { discarded: false, audible: true })).toEqual(['audible']);
    expect(unsupportedArguments(extension('1.2.0'), 'tabs.list', { discarded: false, audible: true })).toEqual([]);
  });

  it('accepts a call that leaves them out', () => {
    expect(unsupportedArguments(extension('1.1.0'), 'tabs.list', { pinned: true, discarded: undefined })).toEqual([]);
    expect(unsupportedArguments(extension('1.1.0'), 'tabs.list', undefined)).toEqual([]);
  });

  it('finds values that the extension does not have, also inside lists', () => {
    expect(unsupportedArguments(extension('1.1.0'), 'tabs.group', { tabIds: [1], color: 'orange' })).toEqual(['color "orange"']);
    expect(unsupportedArguments(extension('1.1.0'), 'tabs.group', { tabIds: [1], color: 'blue' })).toEqual([]);
    const groups = [{ title: 'A', tabIds: [1], color: 'orange' }, { title: 'B', tabIds: [2], color: 'orange' }];
    expect(unsupportedArguments(extension('1.1.0'), 'plan.apply', { groups })).toEqual(['groups.color "orange"']);
  });

  it('leaves methods it does not know to the extension', () => {
    expect(unsupportedArguments(extension('1.1.0'), 'tabs.fold', { tabId: 1 })).toEqual([]);
  });
});
