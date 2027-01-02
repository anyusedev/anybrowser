export const ANYUSE_APP_ORIGIN = 'https://app.anyuse.dev';
export const ANYUSE_ASK_INSTALLED = 'ANYBROWSER_INSTALLED';

export interface InstalledAnswer {
  version: string;
  canConnect: boolean;
}

interface Sender {
  id?: string | undefined;
  origin?: string | undefined;
}

export const isAnyuseAppAsking = (message: unknown, sender: Sender): boolean =>
  sender.id === undefined &&
  sender.origin === ANYUSE_APP_ORIGIN &&
  typeof message === 'object' &&
  message !== null &&
  (message as { type?: unknown }).type === ANYUSE_ASK_INSTALLED;
