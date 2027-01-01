import { SERVER_NAME } from '@anybrowser/protocol';
import { findNodeAtLocation, getNodeValue, parseTree, type Node, type ParseError } from 'jsonc-parser';
import { existingEntry, isObject, type Outcome } from './agent.ts';
import { readIfExists, replaceFile } from './machine.ts';

const BYTE_ORDER_MARK = '\uFEFF';
const SERVERS_KEY = 'mcpServers';

interface Config {
  mark: string;
  text: string;
  root: Node;
  servers: Node | undefined;
}

function readConfig(path: string): Config | undefined {
  const raw = readIfExists(path);
  const mark = raw.startsWith(BYTE_ORDER_MARK) ? BYTE_ORDER_MARK : '';
  const text = raw.slice(mark.length).trim() ? raw.slice(mark.length) : '{}\n';
  const errors: ParseError[] = [];
  const root = parseTree(text, errors, { allowTrailingComma: true });
  if (errors.length > 0 || root?.type !== 'object') return undefined;
  const servers = findNodeAtLocation(root, [SERVERS_KEY]);
  return servers && servers.type !== 'object' ? undefined : { mark, text, root, servers };
}

const valueOf = (servers: Node | undefined): Record<string, unknown> => {
  const value: unknown = servers && getNodeValue(servers);
  return isObject(value) ? value : {};
};

export function serversIn(path: string): Record<string, unknown> | undefined {
  const config = readConfig(path);
  return config && valueOf(config.servers);
}

function insertFirst(text: string, parent: Node, depth: number, key: string, value: unknown): string {
  const indent = /\n([ \t]+)\S/.exec(text)?.[1] ?? '  ';
  const newline = text.includes('\r\n') ? '\r\n' : '\n';
  const start = parent.offset + 1;
  const isEmpty = !parent.children?.length;
  const isOneLine = !text.slice(start, parent.offset + parent.length).includes('\n');
  const property = `${JSON.stringify(key)}: ${JSON.stringify(value, null, indent)}`;
  const lines = property.split('\n').map((line) => newline + indent.repeat(depth) + line);
  const ending = isEmpty ? (isOneLine ? newline + indent.repeat(depth - 1) : '') : ',';
  return text.slice(0, start) + lines.join('') + ending + text.slice(start);
}

export function addToJsonConfig(path: string, entry: object): Outcome {
  const config = readConfig(path);
  if (!config) return { status: 'failed', reason: `${path} is not a JSON file this command can read, so it was left alone.` };
  const { mark, text, root, servers } = config;
  const existing = existingEntry(valueOf(servers));
  if (existing) return existing;

  const updated = servers
    ? insertFirst(text, servers, 2, SERVER_NAME, entry)
    : insertFirst(text, root, 1, SERVERS_KEY, { [SERVER_NAME]: entry });
  replaceFile(path, mark + updated);
  return { status: 'added', where: path };
}
