import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { Agent } from '../install/agent.ts';
import { addToJsonConfig } from '../install/jsonConfig.ts';
import type { Machine } from '../install/machine.ts';
import { launch } from '../launch.ts';

const cursorFolder = ({ home }: Machine) => join(home, '.cursor');

export const cursor: Agent = {
  id: 'cursor',
  label: 'Cursor (now Grok Build)',
  isFound: (machine) => existsSync(cursorFolder(machine)),
  install: (machine) => addToJsonConfig(join(cursorFolder(machine), 'mcp.json'), launch),
};
