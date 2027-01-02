import type { AgentSession } from '@anybrowser/protocol';
import { canClick, clickedLabel, isListening, isReconnecting, totalUnseen, unseenCount, type ChatMessage, type Conversation, type Conversations } from '../background/chat.ts';
import { clockTime, plural, relativeTime, t, type MessageKey } from '../i18n/messages.ts';

export type ConversationState = 'waiting' | 'away' | 'reconnecting' | 'disconnected' | 'ended';

export type ConversationGroup = 'open' | 'past';

export interface ConversationOption {
  key: string;
  label: string;
  group: ConversationGroup;
}

export interface ButtonView {
  label: string;
  look: 'plain' | 'primary' | 'chosen';
  disabled: boolean;
}

export interface MessageView {
  key: string;
  seq: number;
  from: ChatMessage['from'];
  text: string;
  meta: string;
  buttons: ButtonView[];
}

export interface PanelView {
  options: ConversationOption[];
  pickConversation: boolean;
  unseenElsewhere: number;
  selected?: string;
  title: string;
  state?: ConversationState;
  status: string;
  messages: MessageView[];
  canSend: boolean;
  composerHint: string;
  canEnd: boolean;
  canRemove: boolean;
}

export interface PanelChoice {
  chosen?: string;
  shown?: string;
}

const STATUS = {
  waiting: 'chatStatusWaiting',
  away: 'chatStatusAway',
  reconnecting: 'chatStatusReconnecting',
  disconnected: 'chatStatusDisconnected',
  ended: 'chatStatusEnded',
} as const satisfies Record<ConversationState, MessageKey>;

const HINT = {
  waiting: 'chatHintWaiting',
  away: 'chatHintAway',
  reconnecting: 'chatHintReconnecting',
  disconnected: 'chatHintDisconnected',
  ended: 'chatHintEnded',
} as const satisfies Record<ConversationState, MessageKey>;

export function conversationState(conversation: Conversation, agents: AgentSession[], now: number): ConversationState {
  if (conversation.ended) return 'ended';
  if (!agents.some((agent) => agent.sessionId === conversation.sessionId)) return isReconnecting(conversation, now) ? 'reconnecting' : 'disconnected';
  return isListening(conversation, now) ? 'waiting' : 'away';
}

const groupOf = (state: ConversationState): ConversationGroup => (state === 'ended' || state === 'disconnected' ? 'past' : 'open');

function sortedByGroup(conversations: Conversations, agents: AgentSession[], now: number) {
  return Object.values(conversations)
    .map((conversation) => ({ conversation, group: groupOf(conversationState(conversation, agents, now)) }))
    .sort((a, b) => Number(a.group === 'past') - Number(b.group === 'past') || b.conversation.updatedAt - a.conversation.updatedAt);
}

export function chooseConversation(conversations: Conversations, agents: AgentSession[], now: number, { chosen, shown }: PanelChoice = {}): string | undefined {
  if (chosen !== undefined && conversations[chosen]) return chosen;
  const sorted = sortedByGroup(conversations, agents, now);
  const stillOpen = sorted.find(({ conversation, group }) => conversation.key === shown && group === 'open');
  return (stillOpen ?? sorted[0])?.conversation.key;
}

const lastCheckedAt = ({ checkedAt, messages, updatedAt }: Conversation) => checkedAt ?? messages.filter((message) => message.from === 'agent').at(-1)?.at ?? updatedAt;

function statusText(state: ConversationState, conversation: Conversation, now: number): string {
  return state === 'away' ? t(STATUS.away, relativeTime(lastCheckedAt(conversation), now)) : t(STATUS[state]);
}

function messageMeta(message: ChatMessage, conversation: Conversation): string {
  if (message.from !== 'user') return clockTime(message.at);
  const read = t(message.seq <= conversation.delivered ? 'chatReadByAgent' : 'chatNotReadYet');
  return `${clockTime(message.at)} · ${read}`;
}

function buttonViews(message: ChatMessage, conversation: Conversation, canSend: boolean): ButtonView[] {
  const chosen = clickedLabel(conversation, message);
  const clickable = canSend && canClick(conversation, message);
  return (message.buttons ?? []).map(({ label, primary }) => {
    if (label === chosen) return { label, look: 'chosen', disabled: true };
    return { label, look: primary && clickable ? 'primary' : 'plain', disabled: !clickable };
  });
}

export function panelView(conversations: Conversations, agents: AgentSession[], now: number, choice: PanelChoice = {}): PanelView {
  const selected = chooseConversation(conversations, agents, now, choice);
  const options = sortedByGroup(conversations, agents, now).map(({ conversation, group }) => {
    const unseen = conversation.key === selected ? 0 : unseenCount(conversation);
    return { key: conversation.key, label: unseen ? plural('chatUnseen', unseen, conversation.title) : conversation.title, group };
  });
  const conversation = selected === undefined ? undefined : conversations[selected];
  if (!conversation) {
    return { options, pickConversation: false, unseenElsewhere: 0, title: t('chatTitle'), status: '', messages: [], canSend: false, composerHint: '', canEnd: false, canRemove: false };
  }
  const state = conversationState(conversation, agents, now);
  const canSend = groupOf(state) === 'open';
  return {
    options,
    pickConversation: options.length > 1,
    unseenElsewhere: totalUnseen(conversations) - unseenCount(conversation),
    selected,
    title: conversation.title,
    state,
    status: statusText(state, conversation, now),
    messages: conversation.messages.map((message) => ({
      key: `${conversation.key}-${message.seq}`,
      seq: message.seq,
      from: message.from,
      text: message.text,
      meta: messageMeta(message, conversation),
      buttons: buttonViews(message, conversation, canSend),
    })),
    canSend,
    composerHint: t(HINT[state]),
    canEnd: canSend,
    canRemove: !canSend,
  };
}

export const canSubmit = (view: Pick<PanelView, 'canSend'>, draft: string, sending: boolean) => view.canSend && !sending && draft.trim() !== '';
