import { describe, expect, it } from 'vitest';
import type { AgentSession } from '@anybrowser/protocol';
import type { Conversation } from '../background/chat.ts';
import { canSubmit, chooseConversation, panelView } from './view.ts';

const NOW = 1_700_000_000_000;

const conversation = (sessionId: string, extra: Partial<Conversation> = {}): Conversation => ({
  id: `conversation-${sessionId}`,
  key: sessionId,
  sessionId,
  title: `claude-code in ${sessionId}`,
  messages: [],
  nextSeq: 1,
  acknowledged: 0,
  delivered: 0,
  seenByUser: 0,
  listeningUntil: 0,
  ended: false,
  updatedAt: NOW,
  ...extra,
});

const session = (sessionId: string, extra: Partial<AgentSession> = {}): AgentSession => ({
  serverVersion: '1.0.0',
  client: { name: 'claude-code', version: '2.0.0' },
  sessionId,
  ...extra,
});

describe('panelView', () => {
  it('explains how to start when there is no conversation', () => {
    const view = panelView({}, [], NOW);
    expect(view).toMatchObject({ title: 'Agent chat', canSend: false, options: [], pickConversation: false, canEnd: false, canRemove: false });
    expect(view.selected).toBeUndefined();
  });

  it('shows a waiting agent and lets the user reply', () => {
    const view = panelView({ a: conversation('a', { listeningUntil: NOW + 1_000 }) }, [session('a')], NOW);
    expect(view).toMatchObject({ selected: 'a', state: 'waiting', status: 'Waiting for your reply', canSend: true, canEnd: true, canRemove: false });
  });

  it('shows when an agent that is not waiting last used this chat', () => {
    const view = panelView({ a: conversation('a', { checkedAt: NOW - 5 * 60_000 }) }, [session('a')], NOW);
    expect(view).toMatchObject({ state: 'away', status: 'Agent checked this chat 5 minutes ago', canSend: true });
    expect(view.composerHint).toMatch(/reads your message when it next checks/);
  });

  it('keeps the activity of other agent sessions on the same connection out of the status', () => {
    const shared = [session('desktop', { activity: { lastUsedAt: NOW, lastTool: 'chrome_page_click', calls: 3, instances: [] } })];
    const conversations = {
      a: conversation('a', { sessionId: 'desktop', checkedAt: NOW - 3 * 60 * 60_000 }),
      b: conversation('b', { sessionId: 'desktop', checkedAt: NOW, listeningUntil: NOW + 1_000 }),
    };
    expect(panelView(conversations, shared, NOW, { chosen: 'a' }).status).toBe('Agent checked this chat 3 hours ago');
    expect(panelView(conversations, shared, NOW, { chosen: 'b' }).status).toBe('Waiting for your reply');
  });

  it('dates a conversation kept from an older version by the last message of its agent', () => {
    const messages = [
      { seq: 1, from: 'agent' as const, text: 'What next?', at: NOW - 10 * 60_000 },
      { seq: 2, from: 'user' as const, text: 'Group tabs', at: NOW },
    ];
    expect(panelView({ a: conversation('a', { messages }) }, [session('a')], NOW).status).toBe('Agent checked this chat 10 minutes ago');
  });

  it('keeps the chat open while a dropped agent reconnects', () => {
    const view = panelView({ a: conversation('a', { goneAt: NOW - 1_000 }) }, [], NOW);
    expect(view).toMatchObject({ state: 'reconnecting', status: 'Agent reconnecting', canSend: true, canEnd: true, canRemove: false });
    expect(view.composerHint).toMatch(/wait here until it reconnects/);
    expect(panelView({ a: conversation('a', { goneAt: NOW - 11 * 60_000 }) }, [], NOW).state).toBe('disconnected');
  });

  it('stops replies once the agent session closes or the chat ends', () => {
    expect(panelView({ a: conversation('a') }, [], NOW)).toMatchObject({ state: 'disconnected', canSend: false, canEnd: false, canRemove: true });
    expect(panelView({ a: conversation('a', { ended: true }) }, [session('a')], NOW)).toMatchObject({ state: 'ended', canSend: false, canRemove: true });
  });

  it('marks which of the user messages the agent has read', () => {
    const messages = [
      { seq: 1, from: 'agent' as const, text: 'What next?', at: NOW },
      { seq: 2, from: 'user' as const, text: 'Group tabs', at: NOW },
      { seq: 3, from: 'user' as const, text: 'Also pin mail', at: NOW },
    ];
    const view = panelView({ a: conversation('a', { messages, delivered: 2 }) }, [session('a')], NOW);
    expect(view.messages.map((message) => message.meta.split(' · ')[1])).toEqual([undefined, 'read by the agent', 'not read yet']);
  });

  describe('buttons under a message', () => {
    const question = { seq: 1, from: 'agent' as const, text: 'Submit?', at: NOW, buttons: [{ label: 'Submit', primary: true }, { label: 'Not yet' }] };
    const buttonsOf = (extra: Partial<Conversation>, agents = [session('a')]) => panelView({ a: conversation('a', extra) }, agents, NOW).messages[0]!.buttons;
    const closed = [
      { label: 'Submit', look: 'plain', disabled: true },
      { label: 'Not yet', look: 'plain', disabled: true },
    ];

    it('can be clicked while the agent is there, with the main one highlighted', () => {
      expect(buttonsOf({ messages: [question] })).toEqual([
        { label: 'Submit', look: 'primary', disabled: false },
        { label: 'Not yet', look: 'plain', disabled: false },
      ]);
    });

    it('show which one was chosen', () => {
      expect(buttonsOf({ messages: [question, { seq: 2, from: 'user', text: 'Not yet', at: NOW, clickedIn: 1 }] })).toEqual([closed[0], { label: 'Not yet', look: 'chosen', disabled: true }]);
    });

    it('stop working once the conversation moved on or is over', () => {
      const typed = { seq: 2, from: 'user' as const, text: 'Wait', at: NOW };
      expect(buttonsOf({ messages: [question, typed] })[0]!.disabled).toBe(false);
      expect(buttonsOf({ messages: [question, typed, { seq: 3, from: 'agent', text: 'Waiting', at: NOW }] })).toEqual(closed);
      expect(buttonsOf({ messages: [question], ended: true })).toEqual(closed);
      expect(buttonsOf({ messages: [question] }, [])).toEqual(closed);
    });
  });

  it('lists other conversations with their unseen messages', () => {
    const conversations = {
      a: conversation('a', { updatedAt: NOW }),
      b: conversation('b', { updatedAt: NOW - 5, messages: [{ seq: 1, from: 'agent', text: 'Done', at: NOW - 5 }] }),
    };
    const view = panelView(conversations, [session('a'), session('b')], NOW);
    expect(view.options).toEqual([
      { key: 'a', label: 'claude-code in a', group: 'open' },
      { key: 'b', label: 'claude-code in b (1 new)', group: 'open' },
    ]);
    expect(view.pickConversation).toBe(true);
    expect(view.unseenElsewhere).toBe(1);
  });

  it('lists open conversations before the ones that ended or lost their agent', () => {
    const conversations = {
      ended: conversation('ended', { updatedAt: NOW, ended: true }),
      gone: conversation('gone', { updatedAt: NOW - 1 }),
      reconnecting: conversation('reconnecting', { updatedAt: NOW - 3, goneAt: NOW - 1_000 }),
      live: conversation('live', { updatedAt: NOW - 2 }),
    };
    const view = panelView(conversations, [session('live')], NOW);
    expect(view.options.map(({ key, group }) => [key, group])).toEqual([
      ['live', 'open'],
      ['reconnecting', 'open'],
      ['ended', 'past'],
      ['gone', 'past'],
    ]);
    expect(view.selected).toBe('live');
  });

  it('shows a single conversation by its title instead of a picker', () => {
    const view = panelView({ a: conversation('a') }, [session('a')], NOW);
    expect(view).toMatchObject({ title: 'claude-code in a', pickConversation: false });
  });

  it('offers exactly one conversation action: end while it runs, remove once it is over', () => {
    const actions = (view: { canEnd: boolean; canRemove: boolean }) => [view.canEnd && 'end', view.canRemove && 'remove'].filter(Boolean);
    expect(actions(panelView({ a: conversation('a', { listeningUntil: NOW + 1_000 }) }, [session('a')], NOW))).toEqual(['end']);
    expect(actions(panelView({ a: conversation('a') }, [session('a')], NOW))).toEqual(['end']);
    expect(actions(panelView({ a: conversation('a', { goneAt: NOW - 1_000 }) }, [], NOW))).toEqual(['end']);
    expect(actions(panelView({ a: conversation('a') }, [], NOW))).toEqual(['remove']);
    expect(actions(panelView({ a: conversation('a', { ended: true }) }, [session('a')], NOW))).toEqual(['remove']);
  });
});

describe('chooseConversation', () => {
  it('keeps the one the user picked and otherwise prefers the latest open conversation', () => {
    const conversations = {
      old: conversation('old', { updatedAt: NOW - 100 }),
      ended: conversation('ended', { updatedAt: NOW, ended: true }),
      gone: conversation('gone', { updatedAt: NOW }),
    };
    const agents = [session('old')];
    expect(chooseConversation(conversations, agents, NOW)).toBe('old');
    expect(chooseConversation(conversations, agents, NOW, { chosen: 'ended' })).toBe('ended');
    expect(chooseConversation(conversations, agents, NOW, { chosen: 'missing' })).toBe('old');
  });

  it('stays on the open conversation being shown when another agent writes', () => {
    const conversations = { shown: conversation('shown', { updatedAt: NOW - 100 }), other: conversation('other', { updatedAt: NOW }) };
    const agents = [session('shown'), session('other')];
    expect(chooseConversation(conversations, agents, NOW, { shown: 'shown' })).toBe('shown');
    expect(chooseConversation(conversations, agents, NOW)).toBe('other');
    expect(chooseConversation(conversations, [session('other')], NOW, { shown: 'shown' })).toBe('other');
  });
});

describe('canSubmit', () => {
  it('only sends a non-blank draft to a chat that accepts replies and is not already sending', () => {
    expect(canSubmit({ canSend: true }, 'Pin the inbox', false)).toBe(true);
    expect(canSubmit({ canSend: true }, '  \n ', false)).toBe(false);
    expect(canSubmit({ canSend: true }, 'Pin the inbox', true)).toBe(false);
    expect(canSubmit({ canSend: false }, 'Pin the inbox', false)).toBe(false);
  });
});
