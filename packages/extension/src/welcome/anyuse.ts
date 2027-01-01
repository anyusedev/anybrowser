import type { AnyuseProblem, AnyuseStatus } from '../background/anyuse/status.ts';
import { t, type MessageKey } from '../i18n/messages.ts';

const problems: Record<AnyuseProblem, MessageKey> = {
  declined: 'anyuseDeclined',
  removed: 'anyuseRemoved',
  replaced: 'anyuseReplaced',
  outdated: 'anyuseOutdated',
  unreachable: 'anyuseUnreachable',
};

export function describeAnyuse({ state, name = '', problem }: Pick<AnyuseStatus, 'state' | 'name' | 'problem'>): string {
  if (state === 'connected') return t('anyuseConnected', name);
  if (state === 'connecting') return t('anyuseConnecting');
  return problem ? t(problems[problem]) : '';
}
