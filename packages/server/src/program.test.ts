import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { findProgram, programModule } from './program.ts';

const directory = mkdtempSync(join(tmpdir(), 'anybrowser-program-'));
afterAll(() => rmSync(directory, { recursive: true, force: true }));

function fileWithMode(name: string, mode: number): string {
  const path = join(directory, name);
  writeFileSync(path, '');
  chmodSync(path, mode);
  return path;
}

describe('the Go program of this computer', () => {
  it('is in the package for its system and processor', () => {
    expect(programModule('darwin', 'arm64')).toBe('@anyusedev/anybrowser-darwin-arm64/bin/anybrowser');
    expect(programModule('win32', 'x64')).toBe('@anyusedev/anybrowser-win32-x64/bin/anybrowser.exe');
  });

  it('is found when npm installed it', () => {
    const program = fileWithMode('runnable', 0o755);
    expect(findProgram((module) => (module === programModule(process.platform, process.arch) ? program : ''))).toBe(program);
  });

  it('is not found when npm left it out', () => {
    expect(findProgram(() => { throw new Error('Cannot find module'); })).toBeUndefined();
  });

  it('is not used when it cannot run', () => {
    const program = fileWithMode('plain', 0o644);
    expect(findProgram(() => program)).toBeUndefined();
  });
});
