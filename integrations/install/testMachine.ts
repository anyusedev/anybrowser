import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import type { Machine } from './machine.ts';

export interface TestMachine extends Machine {
  ran: string[][];
  folder(path: string): void;
  write(path: string, content: string): void;
  read(path: string): string;
  has(path: string): boolean;
  addCommand(name: string): string;
}

export function testMachine(overrides: Partial<Pick<Machine, 'platform' | 'run'>> = {}): TestMachine {
  const home = mkdtempSync(join(tmpdir(), 'anybrowser-install-'));
  const ran: string[][] = [];
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(home, path)), { recursive: true });
    writeFileSync(join(home, path), content);
  };
  return {
    platform: 'linux',
    home,
    env: { PATH: join(home, 'bin') },
    run: (command, args) => {
      ran.push([command, ...args]);
      return { ok: true, output: '' };
    },
    ...overrides,
    ran,
    folder: (path) => void mkdirSync(join(home, path), { recursive: true }),
    write,
    read: (path) => readFileSync(join(home, path), 'utf8'),
    has: (path) => existsSync(join(home, path)),
    addCommand(name) {
      write(`bin/${name}`, '');
      chmodSync(join(home, 'bin', name), 0o755);
      return join(home, 'bin', name);
    },
  };
}
