import { SERVER_NAME, SERVER_PACKAGE } from '@anybrowser/protocol';
import type { Machine } from './machine.ts';

export type Outcome =
  | { status: 'added'; where: string }
  | { status: 'present'; as: string }
  | { status: 'failed'; reason: string };

export interface Agent {
  id: string;
  label: string;
  isFound(machine: Machine): boolean;
  install(machine: Machine): Outcome;
}

const PACKAGES = [SERVER_PACKAGE, 'agent-browser-bridge-mcp'];

export const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const startsOurServer = (entry: unknown) => {
  if (!isObject(entry)) return false;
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
