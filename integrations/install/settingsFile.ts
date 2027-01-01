import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { SERVER_NAME } from '@anybrowser/protocol';
import { launch } from '../launch.ts';
import { existingEntry, type Agent, type Outcome } from './agent.ts';
import { isObject, nest, type Format, type Settings } from './formats/format.ts';
import { json } from './formats/json.ts';
import { findCommand, readIfExists, replaceFile, type Machine } from './machine.ts';

const BYTE_ORDER_MARK = '\uFEFF';

export interface SettingsFile {
  id: string;
  label: string;
  files(machine: Machine): [string, ...string[]];
  foundBy?: { command?: string; paths?(machine: Machine): string[] };
  format?: Format;
  serversAt?: string[];
  entry?: object;
}

const withoutMark = (text: string) => (text.startsWith(BYTE_ORDER_MARK) ? text.slice(BYTE_ORDER_MARK.length) : text);

const hasOnlyWindowsNewlines = (text: string) => text.includes('\r\n') && !/(^|[^\r])\n/.test(text);

const refuse = (path: string, problem: string): Outcome => ({ status: 'failed', reason: `${path} ${problem}, so it was left alone.` });

function serversIn(settings: Settings | undefined, serversAt: string[]): Settings | undefined {
  let servers: unknown = settings;
  for (const key of serversAt) servers = isObject(servers) ? (servers[key] ?? {}) : undefined;
  return isObject(servers) ? servers : undefined;
}

function withEntry(settings: Settings, [key, ...rest]: string[], entry: object): Settings {
  const inner = settings[key!];
  return { ...settings, [key!]: rest.length === 0 ? entry : withEntry(isObject(inner) ? inner : {}, rest, entry) };
}

const samePlainData = (one: unknown, other: unknown) => isDeepStrictEqual(structuredClone(one), structuredClone(other));

export interface SettingsFileAgent extends Agent {
  existing(machine: Machine): Outcome | undefined;
}

export function settingsFileAgent(options: SettingsFile): SettingsFileAgent {
  const { id, label, files, foundBy = {}, format = json, serversAt = ['mcpServers'], entry = launch } = options;
  const { command, paths = (machine: Machine) => files(machine).map(dirname) } = foundBy;
  const entryAt = [...serversAt, SERVER_NAME];

  const existingIn = (path: string): Outcome | undefined => {
    const servers = serversIn(format.parse(withoutMark(readIfExists(path))), serversAt);
    return servers ? existingEntry(servers) : refuse(path, 'is not a settings file this command can read');
  };

  const addTo = (path: string): Outcome => {
    const raw = readIfExists(path);
    const text = withoutMark(raw);
    const mark = raw.slice(0, raw.length - text.length);
    const isWindowsText = hasOnlyWindowsNewlines(text);
    const updated = format.insert(isWindowsText ? text.replaceAll('\r\n', '\n') : text, entryAt, entry);
    const expected = withEntry(format.parse(text)!, entryAt, entry);
    if (updated === undefined || !samePlainData(format.parse(updated), expected)) {
      return refuse(path, 'lists its MCP servers in a form this command cannot extend');
    }
    replaceFile(path, mark + (isWindowsText ? updated.replaceAll('\n', '\r\n') : updated));
    return { status: 'added', where: path };
  };

  const existing = (machine: Machine) => files(machine).map(existingIn).find((outcome) => outcome !== undefined);

  return {
    id,
    label,
    byHand: format.print(nest(entryAt, entry)),
    isFound: (machine) => paths(machine).some((path) => existsSync(path)) || (command !== undefined && findCommand(machine, command) !== undefined),
    existing,
    install(machine) {
      const candidates = files(machine);
      return existing(machine) ?? addTo(candidates.find((path) => existsSync(path)) ?? candidates[0]);
    },
  };
}
