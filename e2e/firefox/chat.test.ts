import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CHAT_RECEIVE_TOOL, CHAT_SEND_TOOL } from '@anybrowser/protocol';
import { extensionIsBefore, serverIsBefore, type Tab } from '../support/harness.ts';
import { startFirefoxHarness, type FirefoxHarness } from '../support/firefox/harness.ts';

interface Inbox {
  messages: Array<{ text: string; clickedButtonIn?: string; viewingTab?: { title: string; url: string } }>;
  ended?: boolean;
}

const PANEL = 'src/sidepanel/index.html';
const ME = { agentSessionId: 'e2e-agent', agentSessionName: 'Tidy my tabs' };
const FIREFOX_HAS_CHAT = !extensionIsBefore('0.9.0') && !serverIsBefore('0.9.0');

let harness: FirefoxHarness;

beforeAll(async () => {
  harness = await startFirefoxHarness({ agentName: 'e2e-agent' });
  await harness.window.pinToolbarButton();
});

afterAll(async () => {
  await harness?.close();
});

const inPanel = <T>(expression: string) => harness.evaluateInExtensionPage<T>(PANEL, expression);
const panelText = (selector: string) => inPanel<string[]>(`[...document.querySelectorAll('${selector}')].map((element) => element.textContent)`).catch(() => []);
const send = (args: Record<string, unknown>) => harness.agent.call<Inbox>(CHAT_SEND_TOOL, { ...ME, ...args });

async function openChat() {
  if ((await harness.window.openSidebar()) === null) await harness.window.clickToolbarButton();
  await expect.poll(() => harness.window.openSidebar()).toBe('anybrowser');
  await expect.poll(() => inPanel<string>('document.readyState').catch(() => 'closed')).toBe('complete');
}

const reply = (text: string) =>
  inPanel(`(() => {
    const input = document.getElementById('input');
    input.value = ${JSON.stringify(text)};
    input.dispatchEvent(new Event('input'));
    document.getElementById('send').click();
  })()`);

describe.runIf(FIREFOX_HAS_CHAT)('the chat in the Firefox sidebar', () => {
  it('stays closed after installing, and opens and closes from the toolbar button', async () => {
    expect(await harness.window.openSidebar()).toBeNull();
    await openChat();
    expect(await inPanel('document.getElementById("empty").checkVisibility()')).toBe(true);
    await harness.window.clickToolbarButton();
    await expect.poll(() => harness.window.openSidebar()).toBeNull();
  });

  it('counts unread messages on the toolbar button until the sidebar shows them', async () => {
    await send({ text: 'Are you there?', waitForReply: false });
    await expect.poll(() => harness.window.toolbarBadge()).toBe('1');
    await openChat();
    await expect.poll(() => panelText('.message.from-agent .text')).toEqual(['Are you there?']);
    await expect.poll(() => harness.window.toolbarBadge()).toBe('');
  });

  it('hands a reply back to the agent with the tab the user is looking at', async () => {
    const tab = await harness.openFixture('form.html?chat');
    await openChat();
    const answered = send({ text: 'What next?', timeoutSeconds: 20 });
    await expect.poll(() => panelText('.message.from-agent .text')).toContain('What next?');
    await reply('Pin this tab');
    expect((await answered).messages).toEqual([expect.objectContaining({ text: 'Pin this tab', viewingTab: { title: tab.title, url: tab.url } })]);
    await expect.poll(() => panelText('.message.from-user .meta')).toEqual([expect.stringContaining('read by the agent')]);
  });

  it('hands a click on a button back to the agent', async () => {
    const question = 'Close the docs tab?';
    const answered = send({ text: question, buttons: [{ label: 'Close it', primary: true }, { label: 'Keep it' }], timeoutSeconds: 20 });
    await expect.poll(() => panelText('.choices .choice')).toEqual(['Close it', 'Keep it']);
    await inPanel('document.querySelectorAll(".choices .choice")[1].click()');
    expect((await answered).messages).toEqual([expect.objectContaining({ text: 'Keep it', clickedButtonIn: question })]);
  });

  it('mentions a message the user sends while the agent works', async () => {
    await send({ text: 'Working on it', waitForReply: false });
    await expect.poll(() => panelText('.message.from-agent .text')).toContain('Working on it');
    await reply('Also mute it');
    await expect.poll(() => panelText('.message.from-user .text')).toContain('Also mute it');
    const result = await harness.agent.raw('firefox_windows_list');
    expect(result.content.at(-1)?.text).toBe(`The user sent a new message in the browser chat. Call ${CHAT_RECEIVE_TOOL} to read it.`);
  });

  it('opens the setup page from the gear button', async () => {
    const setupPages = () => harness.agent.call<Tab[]>('firefox_tabs_list', { url: `${harness.origin}/src/welcome/*` });
    const before = (await setupPages()).length;
    await inPanel('document.getElementById("setup-link").click()');
    await expect.poll(async () => (await setupPages()).length).toBe(before + 1);
  });

  it('tells the agent when the user ends the chat', async () => {
    await inPanel('document.getElementById("end").click()');
    await expect.poll(() => panelText('#status')).toEqual(['Chat ended']);
    expect(await harness.agent.call<Inbox>(CHAT_RECEIVE_TOOL, { ...ME, timeoutSeconds: 0 })).toMatchObject({ ended: true });
  });
});

describe.runIf(extensionIsBefore('0.9.0') && !serverIsBefore('0.9.0'))('a released Firefox extension without the chat', () => {
  it('tells the agent to carry on in its own window', async () => {
    const refused = await harness.agent.raw(CHAT_SEND_TOOL, { ...ME, text: 'Hello', waitForReply: false });
    expect(refused.isError).toBe(true);
    expect(refused.text).toMatch(/Firefox extension is version .* does not have browser_chat_send\..*Continue in your own window meanwhile\./);
  });
});
