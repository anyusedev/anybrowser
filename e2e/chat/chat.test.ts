import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright';
import { CHAT_RECEIVE_TOOL, CHAT_SEND_TOOL } from '@anybrowser/protocol';
import { extensionIsBefore, serverIsBefore, startHarness, type Harness } from '../support/harness.ts';

let harness: Harness;
let panel: Page;
const errors: string[] = [];
const ALWAYS_OPENS_FROM_TOOLBAR = !extensionIsBefore('0.8.0');
const ME = { agentSessionId: 'e2e-agent', agentSessionName: 'Tidy my tabs' };

beforeAll(async () => {
  harness = await startHarness();
  panel = await harness.context.newPage();
  panel.on('pageerror', (error) => errors.push(error.message));
  await panel.goto(`chrome-extension://${harness.extensionId}/src/sidepanel/index.html`);
});

afterAll(async () => {
  await harness?.close();
});

interface Inbox {
  sent?: boolean;
  messages: Array<{ text: string; sentAt: string; clickedButtonIn?: string; viewingTab?: { title: string; url: string } }>;
  ended?: boolean;
  next: string;
}

const worker = () => harness.context.serviceWorkers()[0]!;
const opensPanelFromToolbar = () => worker().evaluate<boolean>('chrome.sidePanel.getPanelBehavior().then((behavior) => behavior.openPanelOnActionClick)');
const badge = () => worker().evaluate<string>('chrome.action.getBadgeText({})');

async function reply(text: string) {
  await panel.fill('#input', text);
  await panel.press('#input', 'Enter');
}

describe('the browser chat panel', () => {
  it('opens from the toolbar and explains how to start a chat before there is one', async () => {
    expect(await panel.isVisible('#empty')).toBe(true);
    expect(await panel.textContent('#empty')).toContain('continue_in_browser');
    expect(await panel.isVisible('#composer')).toBe(false);
    expect(await panel.isVisible('#end')).toBe(false);
    expect(await panel.isVisible('#setup-link')).toBe(true);
    expect(await opensPanelFromToolbar()).toBe(ALWAYS_OPENS_FROM_TOOLBAR);
  });

  it('badges the toolbar button while a chat is open', async () => {
    await panel.close();
    await harness.agent.call(CHAT_SEND_TOOL, { ...ME, text: 'Are you there?', waitForReply: false });
    await expect.poll(badge).toBe('1');
    panel = await harness.context.newPage();
    panel.on('pageerror', (error) => errors.push(error.message));
    await panel.goto(`chrome-extension://${harness.extensionId}/src/sidepanel/index.html`);
    await panel.waitForSelector('.message.from-agent >> text=Are you there?');
    await expect.poll(badge).toBe('');
  });

  it('shows the agent message and hands the reply typed in the panel back to the agent', async () => {
    const answered = harness.agent.call<Inbox>(CHAT_SEND_TOOL, { ...ME, text: 'I grouped your tabs. What next?', timeoutSeconds: 60 });
    await panel.waitForSelector('.message.from-agent >> text=I grouped your tabs. What next?');
    await panel.waitForSelector('body[data-state="waiting"]');
    expect(await panel.textContent('#title')).toBe('Tidy my tabs');
    expect(await panel.isVisible('#picker')).toBe(false);
    expect(await panel.isVisible('#end')).toBe(true);
    expect(await panel.isVisible('#remove')).toBe(false);
    expect(await panel.isDisabled('#send')).toBe(true);
    await panel.fill('#input', '   ');
    expect(await panel.isDisabled('#send')).toBe(true);
    await reply('Pin the inbox please');
    const inbox = await answered;
    expect(inbox.messages).toEqual([expect.objectContaining({ text: 'Pin the inbox please', viewingTab: expect.objectContaining({ url: expect.stringContaining('sidepanel') }) })]);
    expect(inbox.next).toContain(CHAT_SEND_TOOL);
    await panel.waitForSelector('.message.from-user .meta >> text=read by the agent');
  });

  it.skipIf(extensionIsBefore('0.9.0') || serverIsBefore('0.9.0'))('shows buttons under a message and hands the click back to the agent', async () => {
    const question = 'Version 0.9.0 is ready. Submit it to the store?';
    const answered = harness.agent.call<Inbox>(CHAT_SEND_TOOL, { ...ME, text: question, buttons: [{ label: 'Submit', primary: true }, { label: 'Not yet' }], timeoutSeconds: 60 });
    const choices = panel.locator('.message.from-agent', { hasText: question }).locator('.choice');
    await expect.poll(() => choices.allTextContents()).toEqual(['Submit', 'Not yet']);
    await choices.nth(1).click();
    const inbox = await answered;
    expect(inbox.messages).toEqual([expect.objectContaining({ text: 'Not yet', clickedButtonIn: question })]);
    await panel.waitForSelector('.message.from-user >> text=Not yet');
    expect(await choices.nth(0).isDisabled()).toBe(true);
    expect(await choices.nth(1).getAttribute('aria-pressed')).toBe('true');
  });

  it.runIf(extensionIsBefore('0.9.0') && !serverIsBefore('0.9.0'))('tells the agent that an older extension has no buttons', async () => {
    const refused = await harness.agent.raw(CHAT_SEND_TOOL, { ...ME, text: 'Submit?', buttons: [{ label: 'Submit' }], waitForReply: false });
    expect(refused.isError).toBe(true);
    expect(refused.text).toContain(`does not support buttons in ${CHAT_SEND_TOOL}. Nothing was sent to the browser.`);
  });

  it('tells the agent about messages sent while it works', async () => {
    await harness.agent.call(CHAT_SEND_TOOL, { ...ME, text: 'Working on it', waitForReply: false });
    await panel.waitForSelector('.message.from-agent >> text=Working on it');
    await panel.fill('#input', 'Also close the docs tab');
    await panel.click('#send');
    await expect.poll(() => panel.inputValue('#input')).toBe('');
    await panel.waitForSelector('.message.from-user >> text=Also close the docs tab');
    const result = await harness.agent.raw('chrome_windows_list');
    expect(result.content.at(-1)?.text).toBe(`The user sent a new message in the browser chat. Call ${CHAT_RECEIVE_TOOL} to read it.`);
    const inbox = await harness.agent.call<Inbox>(CHAT_RECEIVE_TOOL, { ...ME, timeoutSeconds: 0 });
    expect(inbox.messages.map((message) => message.text)).toEqual(['Also close the docs tab']);
  });

  it('lets the user end the chat and tells the waiting agent to stop', async () => {
    const answered = harness.agent.call<Inbox>(CHAT_RECEIVE_TOOL, { ...ME, timeoutSeconds: 60 });
    await panel.waitForSelector('body[data-state="waiting"]');
    await panel.click('#end');
    const inbox = await answered;
    expect(inbox).toMatchObject({ ended: true, messages: [] });
    await panel.waitForSelector('body[data-state="ended"]');
    expect(await panel.isDisabled('#input')).toBe(true);
    expect(await panel.isVisible('#field')).toBe(false);
    expect(await panel.textContent('#composer-hint')).toBe('Ask the agent to continue in the browser to chat again.');
    await panel.waitForSelector('#remove:visible');
    expect(await panel.isVisible('#end')).toBe(false);
    expect(await panel.textContent('.message.from-notice .text')).toBe('You ended the chat.');
    expect(await opensPanelFromToolbar()).toBe(ALWAYS_OPENS_FROM_TOOLBAR);
  });

  it('grows the message box with the draft', async () => {
    await harness.agent.call(CHAT_SEND_TOOL, { agentSessionId: 'e2e-agent-2', agentSessionName: 'Second chat', text: 'Hello again', waitForReply: false });
    await panel.waitForSelector('#picker:visible');
    expect(await panel.isVisible('#title')).toBe(false);
    expect(await panel.inputValue('#conversation')).not.toBe('');
    await panel.waitForSelector('#input:visible');
    const height = () => panel.locator('#input').evaluate((element) => element.getBoundingClientRect().height);
    const single = await height();
    await panel.fill('#input', 'one\ntwo\nthree');
    expect(await height()).toBeGreaterThan(single);
    await panel.fill('#input', '');
    expect(await height()).toBe(single);
  });

  it.skipIf(extensionIsBefore('0.9.0'))('opens the conversation list from its arrow and keeps it open while agents use the browser', async () => {
    const isOpen = () => panel.locator('#conversation').evaluate((element) => element.matches(':open'));
    const box = (await panel.locator('#picker').boundingBox())!;
    await panel.mouse.click(box.x + box.width - 9, box.y + box.height / 2);
    await expect.poll(isOpen).toBe(true);
    const listed = await panel.locator('#conversation option').elementHandles();
    await harness.agent.call(CHAT_SEND_TOOL, { agentSessionId: 'e2e-agent-3', agentSessionName: 'Third chat', text: 'Anyone there?', waitForReply: false });
    await expect.poll(() => panel.textContent('#unseen')).toBe('1');
    expect(await isOpen()).toBe(true);
    expect(await Promise.all(listed.map((option) => option.evaluate((element) => element.isConnected)))).toEqual([true, true]);
    await panel.keyboard.press('Escape');
    await expect.poll(isOpen).toBe(false);
  });

  it.skipIf(extensionIsBefore('0.9.0'))('stays on the conversation being shown and describes only that one', async () => {
    await panel.waitForSelector('#conversation option >> text=Third chat (1 new)', { state: 'attached', timeout: 10_000 });
    expect(await panel.locator('#conversation option:checked').textContent()).toBe('Second chat');
    await harness.agent.call('chrome_windows_list');
    expect(await panel.textContent('#status')).toBe('Agent checked this chat just now');
    await panel.selectOption('#conversation', { label: 'Third chat (1 new)' });
    await panel.waitForSelector('.message.from-agent >> text=Anyone there?');
    await panel.waitForSelector('#unseen', { state: 'hidden' });
    await panel.click('#end');
    await panel.waitForSelector('#remove:visible');
    await panel.click('#remove');
    await expect.poll(() => panel.locator('#conversation option').count()).toBe(2);
  });

  it('removes a finished conversation from the panel', async () => {
    await panel.selectOption('#conversation', { label: 'Tidy my tabs' });
    await panel.click('#remove');
    await panel.waitForSelector('#picker', { state: 'hidden' });
    expect(await panel.textContent('#title')).toBe('Second chat');
  });

  it('runs without page errors', () => {
    expect(errors).toEqual([]);
  });
});
