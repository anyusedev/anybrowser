import {
  ASK_CANCEL_METHOD,
  ASK_SHOW_METHOD,
  ASK_USER_TOOL,
  ASK_WAIT_METHOD,
  browserToolName,
  CHAT_RECEIVE_METHOD,
  CHAT_RECEIVE_TOOL,
  CHAT_SEND_METHOD,
  CHAT_SEND_TOOL,
  LIVE_CONTROL_METHOD,
  LIVE_CONTROL_TOOL,
  LIVE_INPUT_METHOD,
  LIVE_INPUT_TOOL,
  LIVE_WATCH_METHOD,
  NAME_INSTANCE_TOOL,
  SET_INSTANCE_NAME_METHOD,
  toolDefinitions,
  WATCH_TOOL,
  type Browser,
  type Method,
} from '@anybrowser/protocol';
import { LOG_CLEARED_METHOD, type AuditEntry, type AuditTab } from '../background/audit.ts';
import { t, uiLocale } from '../i18n/messages.ts';
import { agentLabel } from '../settings/sessionList.ts';

export type BadgeKind = 'failed' | 'unfinished' | 'private';

export interface CallView {
  key: string;
  day: string;
  time: string;
  tool: string;
  context: string;
  badges: { kind: BadgeKind; text: string }[];
  details: string;
}

const OTHER_TOOLS = new Map<string, string>([
  [ASK_SHOW_METHOD, ASK_USER_TOOL],
  [ASK_WAIT_METHOD, ASK_USER_TOOL],
  [ASK_CANCEL_METHOD, ASK_USER_TOOL],
  [CHAT_SEND_METHOD, CHAT_SEND_TOOL],
  [CHAT_RECEIVE_METHOD, CHAT_RECEIVE_TOOL],
  [LIVE_WATCH_METHOD, WATCH_TOOL],
  [LIVE_CONTROL_METHOD, LIVE_CONTROL_TOOL],
  [LIVE_INPUT_METHOD, LIVE_INPUT_TOOL],
  [SET_INSTANCE_NAME_METHOD, NAME_INSTANCE_TOOL],
]);

export function toolName(method: string, browser: Browser): string {
  if (Object.hasOwn(toolDefinitions, method)) return browserToolName(browser, method as Method);
  return OTHER_TOOLS.get(method) ?? method;
}

export function exported(entry: AuditEntry, browser: Browser) {
  const { id, at, method, outcome, error, tabs, params, ...rest } = entry;
  return { time: new Date(at).toISOString(), tool: toolName(method, browser), method, outcome, error, tabs, params, ...rest, id };
}

const detailsOf = (entry: AuditEntry, browser: Browser) => JSON.stringify(exported(entry, browser), null, 2);

export function matcher(search: string, browser: Browser): (entry: AuditEntry) => boolean {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return () => true;
  return (entry) => {
    const text = JSON.stringify(exported(entry, browser)).toLowerCase();
    return words.every((word) => text.includes(word));
  };
}

const placeOf = ({ title, url }: AuditTab) => [title, url].filter(Boolean).join(' · ');

function contextOf({ agent, method, tabs }: AuditEntry): string {
  if (method === LOG_CLEARED_METHOD) return '';
  const who = agent?.client ? agentLabel(agent) : t('auditUnknownAgent');
  const places = tabs.map(placeOf).filter(Boolean);
  const more = places.length > 1 ? `+${(places.length - 1).toLocaleString(uiLocale())}` : '';
  return [places[0], more, agent?.project ? t('sessionInProject', who, agent.project.name) : who].filter(Boolean).join(' · ');
}

function badgesOf({ outcome, private: isPrivate }: AuditEntry): CallView['badges'] {
  return [
    ...(isPrivate ? [{ kind: 'private' as const, text: t('auditPrivate') }] : []),
    ...(outcome === 'failed' ? [{ kind: 'failed' as const, text: t('auditFailed') }] : []),
    ...(outcome === 'unfinished' ? [{ kind: 'unfinished' as const, text: t('auditUnfinished') }] : []),
  ];
}

export function callView(entry: AuditEntry, browser: Browser): CallView {
  const at = new Date(entry.at);
  return {
    key: entry.id,
    day: at.toLocaleDateString(uiLocale(), { dateStyle: 'full' }),
    time: at.toLocaleTimeString(uiLocale(), { timeStyle: 'medium' }),
    tool: entry.method === LOG_CLEARED_METHOD ? t('auditCleared') : toolName(entry.method, browser),
    context: contextOf(entry),
    badges: badgesOf(entry),
    details: detailsOf(entry, browser),
  };
}

export function byDay(calls: CallView[]): { day: string; calls: CallView[] }[] {
  const days: { day: string; calls: CallView[] }[] = [];
  for (const call of calls) {
    const last = days.at(-1);
    if (last?.day === call.day) last.calls.push(call);
    else days.push({ day: call.day, calls: [call] });
  }
  return days;
}

export const daysLabel = (days: number) =>
  new Intl.NumberFormat(uiLocale(), { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(days);
