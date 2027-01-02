import { z } from 'zod';
import { chatTab, type AgentSession } from '@anybrowser/protocol';
import { t } from '../i18n/messages.ts';
import { ChatStore, totalUnseen, type ChatMessage, type Conversation, type Conversations } from './chat.ts';
import type { PanelHost } from './panelHost.ts';
import { ToolbarBadge } from './toolbarBadge.ts';

export const CHAT_PANEL_PORT = 'chat-panel';
const NOTIFICATION_ID = 'anybrowser-chat';
const NOTIFICATION_ICON = 'icons/icon-128.png';
const NOTIFICATION_PREVIEW_LENGTH = 200;

const key = z.string().min(1);

export const chatPanelMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('CHAT_POST'), key, text: z.string(), tab: chatTab.optional() }),
  z.object({ type: z.literal('CHAT_CLICK'), key, seq: z.number().int(), label: z.string(), tab: chatTab.optional() }),
  z.object({ type: z.literal('CHAT_END'), key }),
  z.object({ type: z.literal('CHAT_REMOVE'), key }),
  z.object({ type: z.literal('CHAT_SEEN'), key }),
]);

export type ChatPanelMessage = z.infer<typeof chatPanelMessage>;

const notifications = () => (chrome as Partial<typeof chrome>).notifications;

export interface ChatPanelOptions {
  host: PanelHost;
  ready?: Promise<void>;
  badge?: ToolbarBadge;
  notificationOptions?: <T extends object>(options: T) => T;
}

export class ChatPanel {
  readonly store: ChatStore;
  private readonly host: PanelHost;
  private readonly badge: ToolbarBadge;
  private readonly notificationOptions: <T extends object>(options: T) => T;
  private openPanels = 0;

  constructor({ host, ready, badge = new ToolbarBadge(), notificationOptions = (options) => options }: ChatPanelOptions) {
    this.host = host;
    this.badge = badge;
    this.notificationOptions = notificationOptions;
    this.store = new ChatStore(chrome.storage.session, {
      ready,
      onChange: (all) => this.reflect(all),
      onAgentMessage: (conversation, message) => this.announce(conversation, message),
    });
    chrome.runtime.onConnect.addListener((port) => {
      if (port.name !== CHAT_PANEL_PORT) return;
      this.openPanels++;
      notifications()?.clear(NOTIFICATION_ID).catch(() => undefined);
      port.onDisconnect.addListener(() => this.openPanels--);
    });
    notifications()?.onClicked.addListener((id) => {
      if (id !== NOTIFICATION_ID) return;
      void this.reveal();
      notifications()?.clear(id).catch(() => undefined);
    });
    void this.store.conversations().then((all) => this.reflect(all));
  }

  async openFromToolbar(windowId: number): Promise<boolean> {
    try {
      await this.host.openFromToolbar(windowId);
      return true;
    } catch {
      return false;
    }
  }

  agentsChanged(agents: AgentSession[]) {
    const liveSessions = new Set(agents.flatMap((agent) => (agent.sessionId === undefined ? [] : [agent.sessionId])));
    void this.store.sessionsChanged(liveSessions).catch(() => undefined);
  }

  handles(message: unknown): message is ChatPanelMessage {
    return chatPanelMessage.safeParse(message).success;
  }

  async handle(message: ChatPanelMessage): Promise<void> {
    switch (message.type) {
      case 'CHAT_POST':
        return this.store.userSays(message.key, message.text, message.tab);
      case 'CHAT_CLICK':
        return this.store.userClicks(message.key, message.seq, message.label, message.tab);
      case 'CHAT_END':
        return this.store.end(message.key);
      case 'CHAT_REMOVE':
        return this.store.remove(message.key);
      case 'CHAT_SEEN':
        return this.store.markSeen(message.key);
    }
  }

  private reflect(all: Conversations) {
    this.badge.showUnread(totalUnseen(all));
  }

  private announce(conversation: Conversation, message: ChatMessage) {
    const api = notifications();
    if (!api || this.openPanels > 0) return;
    const preview = message.text.length > NOTIFICATION_PREVIEW_LENGTH ? `${message.text.slice(0, NOTIFICATION_PREVIEW_LENGTH - 1)}…` : message.text;
    const hint = t('notificationReply');
    const options = this.notificationOptions<chrome.notifications.NotificationCreateOptions>({
      type: 'basic',
      iconUrl: chrome.runtime.getURL(NOTIFICATION_ICON),
      title: conversation.title,
      message: preview,
      contextMessage: hint,
    });
    const shown = 'contextMessage' in options ? options : { ...options, message: `${preview}\n\n${hint}` };
    void api.create(NOTIFICATION_ID, shown).catch(() => undefined);
  }

  private async reveal() {
    const window = await chrome.windows.getLastFocused().catch(() => undefined);
    if (window?.id === undefined) return;
    try {
      await this.host.open(window.id);
    } catch {
      await chrome.windows.update(window.id, { focused: true }).catch(() => undefined);
    }
  }
}
