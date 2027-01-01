import { SERVER_NAME, SERVER_PACKAGE } from '@anybrowser/protocol';
import { isObject } from './formats/format.ts';
import type { Machine } from './machine.ts';

export type Outcome =
  | { status: 'added'; where: string }
  | { status: 'present'; as: string }
  | { status: 'failed'; reason: string };

export interface Agent {
  id: string;
  label: string;
  byHand: string;
  isFound(machine: Machine): boolean;
  install(machine: Machine): Outcome;
}

const PACKAGES = [SERVER_PACKAGE, 'agent-browser-bridge-mcp'];

const startsOurServer = (entry: unknown): boolean => {
  if (!isObject(entry)) return false;
  if (isObject(entry.transport)) return startsOurServer(entry.transport);
  const words = [entry.command, entry.args].flat().filter((word) => typeof word === 'string');
  return words.some((word) => PACKAGES.some((name) => word === name || word.startsWith(`${name}@`)));
};

export function existingEntry(servers: Record<string, unknown>): Outcome | undefined {
  const ours = Object.keys(servers).find((name) => startsOurServer(servers[name]));
  if (ours) return { status: 'present', as: `"${ours}"` };
  if (SERVER_NAME in servers) {
    return { status: 'failed', reason: `It already has a different MCP server called "${SERVER_NAME}". Rename or remove that one first.` };
  }
  return undefined;
}
