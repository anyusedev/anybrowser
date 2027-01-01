import { ASK_WINDOW_PORT, type AskWindowAnswer, type AskWindowContent } from '../background/askWindow.ts';
import { uiLocale } from '../i18n/messages.ts';
import { DeliberateInput, pointerKind } from './deliberate.ts';

const CLOSE_DELAY_MS = 1_200;

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const question = element('question');
const title = element('title');
const actions = element('actions');
const done = element('done');
const confirm = element<HTMLButtonElement>('confirm');
const cancel = element<HTMLButtonElement>('cancel');

let answered = false;

function fitWindow() {
  const needed = question.scrollHeight + [...question.children].reduce((hidden, child) => hidden + child.scrollHeight - child.clientHeight, 0);
  const frame = window.outerHeight - window.innerHeight;
  window.resizeTo(window.outerWidth, Math.min(needed + frame + 1, Math.round(window.screen.availHeight * 0.8)));
}

function show(content: AskWindowContent, answer: (choice: AskWindowAnswer) => void) {
  document.documentElement.lang = uiLocale();
  document.documentElement.dir = content.dir;
  document.title = content.heading;
  element('from').textContent = content.heading;
  element('site').textContent = content.site;
  element('message').textContent = content.message;
  title.textContent = content.title ?? '';
  title.hidden = content.title === undefined;
  confirm.textContent = content.confirmLabel;
  cancel.textContent = content.cancelLabel;
  question.hidden = false;
  fitWindow();

  const input = new DeliberateInput(() => performance.now());
  window.addEventListener('focus', () => input.focused());
  window.addEventListener('blur', () => input.pointerLeft());
  document.documentElement.addEventListener('pointerleave', () => input.pointerLeft());
  for (const type of ['pointerover', 'pointermove'] as const) document.addEventListener(type, () => input.pointerSeen());

  const choose = (choice: AskWindowAnswer, text: string) => (event: MouseEvent) => {
    if (answered || !event.isTrusted || !input.accepts(pointerKind((event as PointerEvent).pointerType))) return;
    answered = true;
    answer(choice);
    actions.hidden = true;
    done.textContent = text;
    done.hidden = false;
    setTimeout(() => window.close(), CLOSE_DELAY_MS);
  };
  confirm.addEventListener('click', choose('confirmed', content.confirmedText));
  cancel.addEventListener('click', choose('cancelled', content.cancelledText));
}

const port = chrome.runtime.connect({ name: ASK_WINDOW_PORT });
port.onMessage.addListener((content: AskWindowContent) => show(content, (choice) => port.postMessage(choice)));
port.onDisconnect.addListener(() => {
  if (!answered) window.close();
});
