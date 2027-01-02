import {
  ASK_USER_TOOL,
  browserLabels,
  CHAT_RECEIVE_TOOL,
  CHAT_SEND_TOOL,
  gapsOf,
  listOf,
  NAME_INSTANCE_TOOL,
  STATUS_TOOL,
  type Browser,
  type HelloMessage,
} from '@anybrowser/protocol';
import { isNewerVersion } from './version.ts';

export const SELF_UPDATING_EXTENSION_VERSION = '0.4.0';

const labelOf = (hello: HelloMessage) => hello.label ?? browserLabels[hello.browser as Browser] ?? hello.browser;

const MAX_NAMES_IN_NOTE = 10;

const meanwhile: Record<string, string> = {
  [ASK_USER_TOOL]: ' Ask in your own window meanwhile.',
  [CHAT_SEND_TOOL]: ' Continue in your own window meanwhile.',
  [CHAT_RECEIVE_TOOL]: ' Continue in your own window meanwhile.',
  [NAME_INSTANCE_TOOL]: ' They can also name the profile on the extension setup page.',
};

function howToUpdateExtension(hello: HelloMessage) {
  if (hello.browser === 'safari') return ' Ask the user to update anybrowser from the Mac App Store.';
  return ` Ask the user to quit and reopen ${labelOf(hello)}, which installs the waiting extension update.`;
}

function compareVersions(hello: HelloMessage, serverVersion: string | undefined) {
  const version = `The ${labelOf(hello)} extension is version ${hello.extensionVersion}`;
  if (!serverVersion) return { isNewer: false, versions: version, update: howToUpdateExtension(hello) };
  if (isNewerVersion(hello.extensionVersion, serverVersion)) {
    return {
      isNewer: true,
      versions: `${version}, newer than this server (${serverVersion}),`,
      update: ' Ask the user to restart this agent session, which starts the latest server (if anybrowser is installed as a plugin, update the plugin first), then list the tools again.',
    };
  }
  if (isNewerVersion(serverVersion, hello.extensionVersion)) {
    return { isNewer: false, versions: `${version}, older than this server (${serverVersion}),`, update: howToUpdateExtension(hello) };
  }
  return { isNewer: false, versions: version, update: '' };
}

export function missingToolMessage(hello: HelloMessage, tool: string, serverVersion?: string) {
  const { isNewer, versions, update } = compareVersions(hello, serverVersion);
  return `${versions} and ${isNewer ? 'no longer has' : 'does not have'} ${tool}.${update}${meanwhile[tool] ?? ''}`;
}

export function unsupportedArgumentsMessage(hello: HelloMessage, tool: string, unsupported: string[], serverVersion?: string) {
  const { isNewer, versions, update } = compareVersions(hello, serverVersion);
  return `${versions} and ${isNewer ? 'no longer supports' : 'does not support'} ${listOf(unsupported)} in ${tool}. Nothing was sent to the browser. Call ${tool} again without ${unsupported.length > 1 ? 'them' : 'it'}.${update}`;
}

export function gapsNote(hello: HelloMessage, serverVersion: string): string | undefined {
  const { missingTools, missingArguments } = gapsOf(hello);
  const names = [...missingTools, ...missingArguments];
  if (!names.length) return undefined;
  const { versions, update } = compareVersions(hello, serverVersion);
  const more = names.length - MAX_NAMES_IN_NOTE;
  const listed = more > 0 ? `${names.slice(0, MAX_NAMES_IN_NOTE).join(', ')} and ${more} more that ${STATUS_TOOL} lists` : listOf(names);
  return `${versions} and does not have ${listed}. Everything else works.${update}`;
}

export function updateNotice(hello: HelloMessage): string | undefined {
  if (hello.browser === 'safari' || !isNewerVersion(SELF_UPDATING_EXTENSION_VERSION, hello.extensionVersion)) return undefined;
  const label = labelOf(hello);
  return `The ${label} extension is version ${hello.extensionVersion}, which cannot install updates while it is connected to an agent. Tell the user to quit and reopen ${label} to install the latest version.`;
}

export function describeForAgent({ services, ...hello }: HelloMessage, serverVersion: string) {
  const { missingTools, missingArguments } = gapsOf({ ...hello, services });
  const gaps = missingTools.length + missingArguments.length > 0;
  const { versions, update } = compareVersions(hello, serverVersion);
  const notice = updateNotice(hello) ?? (gaps ? `${versions.replace(/,$/, '')}.${update}` : undefined);
  return {
    ...hello,
    ...(missingTools.length > 0 && { missingTools }),
    ...(missingArguments.length > 0 && { missingArguments }),
    ...(notice && { notice }),
  };
}
