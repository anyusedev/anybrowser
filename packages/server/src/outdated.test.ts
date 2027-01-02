import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, servicesFor, type HelloMessage } from '@anybrowser/protocol';
import { gapsNote, missingToolMessage, unsupportedArgumentsMessage, updateNotice } from './outdated.ts';

const hello = (extensionVersion: string, extra: Partial<HelloMessage> = {}): HelloMessage => ({
  type: 'hello',
  protocolVersion: PROTOCOL_VERSION,
  extensionVersion,
  userAgent: 'test',
  browser: 'chrome',
  ...extra,
});

describe('missingToolMessage', () => {
  it('names the versions, the tool and how to update Chrome', () => {
    expect(missingToolMessage(hello('0.3.0', { label: 'Chrome' }), 'chrome_tabs_update', '0.5.0')).toBe(
      'The Chrome extension is version 0.3.0, older than this server (0.5.0), and does not have chrome_tabs_update. Ask the user to quit and reopen Chrome, which installs the waiting extension update.',
    );
  });

  it('uses the browser label and leaves out an unknown server version', () => {
    expect(missingToolMessage(hello('0.4.1', { label: 'Edge' }), 'chrome_tabs_wait_for')).toBe(
      'The Edge extension is version 0.4.1 and does not have chrome_tabs_wait_for. Ask the user to quit and reopen Edge, which installs the waiting extension update.',
    );
  });

  it('asks Firefox users to restart Firefox, which installs the waiting update', () => {
    expect(missingToolMessage(hello('0.8.0', { browser: 'firefox' }), 'firefox_tabs_wait_for', '0.9.0')).toBe(
      'The Firefox extension is version 0.8.0, older than this server (0.9.0), and does not have firefox_tabs_wait_for. Ask the user to quit and reopen Firefox, which installs the waiting extension update.',
    );
  });

  it('points Safari users to the Mac App Store', () => {
    expect(missingToolMessage(hello('0.5.0', { browser: 'safari' }), 'safari_tabs_wait_for', '0.6.0')).toMatch(
      /^The Safari extension is version 0\.5\.0, .* Ask the user to update anybrowser from the Mac App Store\.$/,
    );
  });
});

describe('updateNotice', () => {
  it('asks for a browser restart when the extension cannot apply updates by itself', () => {
    expect(updateNotice(hello('0.3.0'))).toBe(
      'The Chrome extension is version 0.3.0, which cannot install updates while it is connected to an agent. Tell the user to quit and reopen Chrome to install the latest version.',
    );
  });

  it('stays quiet for extensions that update themselves and for Safari', () => {
    expect(updateNotice(hello('0.4.0'))).toBeUndefined();
    expect(updateNotice(hello('1.0.0'))).toBeUndefined();
    expect(updateNotice(hello('0.3.0', { browser: 'safari' }))).toBeUndefined();
  });
});

describe('messages for an extension that is not older', () => {
  it('says that a newer extension dropped the tool and how to update the server', () => {
    expect(missingToolMessage(hello('0.12.0'), 'chrome_tabs_discard', '0.9.0')).toBe(
      'The Chrome extension is version 0.12.0, newer than this server (0.9.0), and no longer has chrome_tabs_discard. Ask the user to restart this agent session, which starts the latest server (if anybrowser is installed as a plugin, update the plugin first), then list the tools again.',
    );
  });

  it('suggests no update when both are the same version', () => {
    expect(missingToolMessage(hello('0.9.0', { label: 'Edge' }), 'chrome_reading_list_query', '0.9.0')).toBe('The Edge extension is version 0.9.0 and does not have chrome_reading_list_query.');
  });
});

describe('unsupportedArgumentsMessage', () => {
  it('names several arguments and says to call again without them', () => {
    expect(unsupportedArgumentsMessage(hello('0.8.0', { browser: 'safari' }), 'safari_tabs_list', ['openedAfter', 'order'], '0.9.0')).toBe(
      'The Safari extension is version 0.8.0, older than this server (0.9.0), and does not support openedAfter and order in safari_tabs_list. Nothing was sent to the browser. Call safari_tabs_list again without them. Ask the user to update anybrowser from the Mac App Store.',
    );
  });
});

describe('gapsNote', () => {
  it('stays short when a lot is missing', () => {
    const note = gapsNote(hello('0.8.0', { services: servicesFor('chrome').filter((name) => !name.endsWith('PageService')) }), '0.9.0')!;
    expect(note).toMatch(/does not have chrome_page_\w+(, chrome_page_\w+){9} and \d+ more that browser_status lists\. Everything else works\./);
  });

  it('is empty when nothing is missing', () => {
    expect(gapsNote(hello('1.0.0'), '1.1.0')).toBeUndefined();
  });
});
