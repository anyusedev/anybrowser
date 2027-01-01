import { spawn } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { createRequire } from 'node:module';
import { SERVER_PACKAGE } from '@anybrowser/protocol/constants';

export const SHARED_ENV = 'AGENT_BROWSER_BRIDGE_SHARED';
const PASSED_ON_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;

const fromHere = createRequire(import.meta.url);

export const programModule = (platform: string, arch: string) =>
  `${SERVER_PACKAGE}-${platform}-${arch}/bin/anybrowser${platform === 'win32' ? '.exe' : ''}`;

export function findProgram(resolve: (module: string) => string = fromHere.resolve): string | undefined {
  try {
    const program = resolve(programModule(process.platform, process.arch));
    accessSync(program, constants.X_OK);
    return program;
  } catch {
    return undefined;
  }
}

export function runProgram(program: string): Promise<Error> {
  if (process.platform !== 'win32' && process.execve) process.execve(program, [program], process.env);
  return new Promise((failed) => {
    const child = spawn(program, { stdio: 'inherit', windowsHide: true });
    child.once('error', failed);
    child.once('spawn', () => {
      for (const signal of PASSED_ON_SIGNALS) process.on(signal, () => child.kill(signal));
    });
    child.once('exit', (code) => process.exit(code ?? 1));
  });
}
