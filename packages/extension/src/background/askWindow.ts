import type { PagePrompt } from './ask.ts';
import type { PopoverAnswer, PopoverContent } from './popover.ts';

export const ASK_WINDOW_PAGE = 'src/ask/index.html';
export const ASK_WINDOW_PORT = 'ask-window';

const WIDTH = 400;
const HEIGHT = 240;
const SIDE_MARGIN = 24;
const TOP_MARGIN = 96;

export type AskWindowAnswer = 'confirmed' | 'cancelled';
export type AskWindowContent = Pick<PopoverContent, 'heading' | 'title' | 'message' | 'confirmLabel' | 'cancelLabel' | 'confirmedText' | 'cancelledText' | 'dir'> & { site: string };

interface Place {
  windowId: number;
  tabId: number;
}

interface Question {
  aboutTabId: number;
  aboutUrl: string;
  content: AskWindowContent;
  answer: PopoverAnswer;
  opened: Promise<Place>;
  place?: Place;
  connected?: boolean;
}

export interface AskWindowApis {
  tabs: Pick<typeof chrome.tabs, 'get' | 'onUpdated' | 'onRemoved'>;
  windows: Pick<typeof chrome.windows, 'create' | 'get' | 'remove' | 'update'>;
  runtime: Pick<typeof chrome.runtime, 'getURL' | 'onConnect'>;
}

const withoutHash = (url: string) => url.split('#')[0]!;
const siteOf = (url: string) => {
  try {
    const { protocol, host } = new URL(url);
    return /^https?:$/.test(protocol) ? host : '';
  } catch {
    return '';
  }
};

const isAnswer = (message: unknown): message is AskWindowAnswer => message === 'confirmed' || message === 'cancelled';

function targets(params: unknown) {
  const { tabId, tabIds, windowId } = (params ?? {}) as Record<string, unknown>;
  return { tabIds: [tabId, tabIds].flat(), windowId };
}

export class AskWindows implements PagePrompt {
  private readonly questions = new Map<string, Question>();
  private readonly open = new Map<number, Place & { aboutTabId: number }>();

  constructor(private readonly apis: AskWindowApis) {
    apis.runtime.onConnect.addListener((port) => {
      if (port.name === ASK_WINDOW_PORT) void this.connect(port);
    });
    apis.tabs.onUpdated.addListener((tabId, { url }) => {
      if (url !== undefined) this.tabWent(tabId, url);
    });
    apis.tabs.onRemoved.addListener((tabId) => {
      this.open.delete(tabId);
      for (const question of this.questions.values()) if (question.place?.tabId === tabId) this.settle(question, 'cancelled');
    });
  }

  refuse(params: unknown) {
    const { tabIds, windowId } = targets(params);
    for (const place of this.open.values()) {
      if (place.windowId === windowId || tabIds.includes(place.tabId)) {
        throw new Error("This is anybrowser's window with a question for the user. Agents cannot operate it. Wait for the user to answer.");
      }
    }
  }

  tabAskedAbout(tabId: number): number | undefined {
    return this.open.get(tabId)?.aboutTabId;
  }

  async show(tabId: number, { askId, heading, title, message, confirmLabel, cancelLabel, confirmedText, cancelledText, dir }: PopoverContent) {
    const tab = await this.apis.tabs.get(tabId);
    const aboutUrl = tab.url ?? '';
    const content = { heading, message, confirmLabel, cancelLabel, confirmedText, cancelledText, dir, site: siteOf(aboutUrl), ...(title !== undefined && { title }) };
    const opened = this.openWindow(tab.windowId, dir);
    const question: Question = { aboutTabId: tabId, aboutUrl, content, answer: 'pending', opened };
    this.questions.set(askId, question);
    try {
      question.place = await opened;
      this.open.set(question.place.tabId, { ...question.place, aboutTabId: tabId });
    } catch (err) {
      this.questions.delete(askId);
      throw err;
    }
  }

  async read(_tabId: number, askId: string): Promise<PopoverAnswer> {
    const question = this.questions.get(askId);
    if (!question) return 'gone';
    if (question.answer !== 'pending') this.questions.delete(askId);
    return question.answer;
  }

  async remove(_tabId: number, askId: string): Promise<boolean> {
    const question = this.questions.get(askId);
    if (!question) return false;
    this.questions.delete(askId);
    const wasPending = question.answer === 'pending';
    this.settle(question, 'cancelled');
    return wasPending;
  }

  async reveal(askId: string) {
    const place = this.questions.get(askId)?.place;
    if (place) await this.apis.windows.update(place.windowId, { focused: true });
  }

  private async openWindow(besideWindowId: number, dir: 'ltr' | 'rtl'): Promise<Place> {
    const options = { url: this.apis.runtime.getURL(ASK_WINDOW_PAGE), type: 'popup' as const, focused: true, width: WIDTH, height: HEIGHT };
    const beside = await this.apis.windows.get(besideWindowId).catch(() => undefined);
    const { left = 0, top = 0, width = 0 } = beside ?? {};
    const position = { left: Math.round(dir === 'rtl' ? left + SIDE_MARGIN : left + width - WIDTH - SIDE_MARGIN), top: Math.round(top + TOP_MARGIN) };
    const created = await this.apis.windows.create({ ...options, ...position }).catch(() => this.apis.windows.create(options));
    const tabId = created?.tabs?.[0]?.id;
    if (created?.id === undefined || tabId === undefined) throw new Error('The browser did not open a window for the question.');
    return { windowId: created.id, tabId };
  }

  private async connect(port: chrome.runtime.Port) {
    let gone = false;
    let question: Question | undefined;
    port.onDisconnect.addListener(() => {
      gone = true;
      if (question) this.settle(question, 'cancelled');
    });
    await Promise.allSettled([...this.questions.values()].map(({ opened }) => opened));
    if (gone) return;
    const { sender } = port;
    const isQuestionPage = sender?.frameId === 0 && sender.url === this.apis.runtime.getURL(ASK_WINDOW_PAGE);
    const asked = [...this.questions.values()].find(({ place, answer, connected }) => place?.tabId === sender?.tab?.id && answer === 'pending' && !connected);
    if (!isQuestionPage || !asked) return port.disconnect();
    question = asked;
    asked.connected = true;
    port.onMessage.addListener((message: unknown) => {
      if (isAnswer(message) && asked.answer === 'pending') asked.answer = message;
    });
    port.postMessage(asked.content);
  }

  private tabWent(tabId: number, url: string) {
    for (const question of this.questions.values()) {
      if (question.aboutTabId === tabId && withoutHash(url) !== withoutHash(question.aboutUrl)) this.settle(question, 'gone');
    }
  }

  private settle(question: Question, answer: PopoverAnswer) {
    if (question.answer !== 'pending') return;
    question.answer = answer;
    void question.opened.then(({ windowId }) => this.apis.windows.remove(windowId)).catch(() => undefined);
  }
}
