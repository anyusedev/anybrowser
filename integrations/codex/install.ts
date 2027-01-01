import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { SERVER_NAME } from '@anybrowser/protocol';
import { parse, stringify } from 'smol-toml';
import { existingEntry, isObject, type Agent, type Outcome } from '../install/agent.ts';
import { findCommand, readIfExists, replaceFile, type Machine } from '../install/machine.ts';
import { launch } from '../launch.ts';

const STARTUP_TIMEOUT_SECONDS = 60;

const codexFolder = ({ env, home }: Machine) => env.CODEX_HOME || join(home, '.codex');

const serversIn = (text: string): Record<string, unknown> | undefined => {
  try {
    const servers = parse(text).mcp_servers ?? {};
    return isObject(servers) ? servers : undefined;
  } catch {
    return undefined;
  }
};

const entry = stringify({ mcp_servers: { [SERVER_NAME]: { ...launch, startup_timeout_sec: STARTUP_TIMEOUT_SECONDS } } });

export function addToToml(path: string): Outcome {
  const text = readIfExists(path);
  const servers = serversIn(text);
  if (!servers) return { status: 'failed', reason: `${path} is not valid TOML, so it was left alone.` };
  const existing = existingEntry(servers);
  if (existing) return existing;

  const updated = text.trim() ? `${text.trimEnd()}\n\n${entry}` : entry;
  if (!serversIn(updated)?.[SERVER_NAME]) {
    return { status: 'failed', reason: `${path} lists its MCP servers in a form this command cannot extend, so it was left alone.` };
  }
  replaceFile(path, updated);
  return { status: 'added', where: path };
}

export const codex: Agent = {
  id: 'codex',
  label: 'Codex',
  isFound: (machine) => existsSync(codexFolder(machine)) || findCommand(machine, 'codex') !== undefined,
  install: (machine) => addToToml(join(codexFolder(machine), 'config.toml')),
};
