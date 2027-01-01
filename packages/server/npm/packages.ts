import { execFileSync } from 'node:child_process';
import { copyFileSync, cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SERVER = resolve(import.meta.dirname, '..');
const ROOT = resolve(SERVER, '../..');
const GO_SYSTEMS = { darwin: 'darwin', linux: 'linux', win32: 'windows' } as const;
const GO_ARCHITECTURES = { arm64: 'arm64', x64: 'amd64' } as const;

const manifest = JSON.parse(readFileSync(join(SERVER, 'package.json'), 'utf-8'));
const { devDependencies: _unused, scripts: _unneeded, ...published } = manifest;

export const VERSION: string = manifest.version;
export const MAIN_PACKAGE: string = manifest.name;
export const FORMER_PACKAGE = 'agent-browser-bridge-mcp';

export interface Target {
  system: keyof typeof GO_SYSTEMS;
  architecture: keyof typeof GO_ARCHITECTURES;
}

export interface StagedPackage {
  name: string;
  directory: string;
}

export interface StagedRelease {
  programs: StagedPackage[];
  entries: StagedPackage[];
}

export const TARGETS: Target[] = (['darwin', 'linux', 'win32'] as const).flatMap((system) =>
  (['arm64', 'x64'] as const).map((architecture) => ({ system, architecture })),
);

export const programPackage = ({ system, architecture }: Target) => `${MAIN_PACKAGE}-${system}-${architecture}`;

const writeManifest = (directory: string, content: object) => writeFileSync(join(directory, 'package.json'), `${JSON.stringify(content, null, 2)}\n`);

function createDirectory(into: string, name: string): string {
  const directory = join(into, name.replace('/', '-'));
  mkdirSync(directory, { recursive: true });
  copyFileSync(join(ROOT, 'LICENSE'), join(directory, 'LICENSE'));
  return directory;
}

function stageProgram(into: string, target: Target): StagedPackage {
  const name = programPackage(target);
  const directory = createDirectory(into, name);
  const { system, architecture } = target;
  execFileSync('go', ['build', '-trimpath', '-ldflags=-s -w', '-o', `${join(directory, 'bin')}/`, './cmd/anybrowser'], {
    cwd: join(ROOT, 'server'),
    env: { ...process.env, CGO_ENABLED: '0', GOOS: GO_SYSTEMS[system], GOARCH: GO_ARCHITECTURES[architecture] },
    stdio: 'inherit',
  });
  writeManifest(directory, {
    name,
    version: VERSION,
    description: `The ${MAIN_PACKAGE} program for ${system} ${architecture}. Install ${MAIN_PACKAGE} instead.`,
    license: published.license,
    repository: published.repository,
    os: [system],
    cpu: [architecture],
    files: ['bin'],
    preferUnplugged: true,
  });
  writeFileSync(join(directory, 'README.md'), `# ${name}\n\nThe ${system} ${architecture} program of [${MAIN_PACKAGE}](https://www.npmjs.com/package/${MAIN_PACKAGE}). Install that package instead of this one.\n`);
  return { name, directory };
}

function stageEntry(into: string, name: string, command: string, programs: StagedPackage[]): StagedPackage {
  const directory = createDirectory(into, name);
  cpSync(join(SERVER, 'dist'), join(directory, 'dist'), { recursive: true });
  copyFileSync(join(SERVER, 'README.md'), join(directory, 'README.md'));
  writeManifest(directory, {
    ...published,
    name,
    bin: { [command]: 'dist/index.js' },
    optionalDependencies: Object.fromEntries(programs.map((program) => [program.name, VERSION])),
  });
  return { name, directory };
}

export function stageRelease(into: string, targets = TARGETS): StagedRelease {
  const programs = targets.map((target) => stageProgram(into, target));
  const entries = [stageEntry(into, MAIN_PACKAGE, 'anybrowser', programs), stageEntry(into, FORMER_PACKAGE, FORMER_PACKAGE, programs)];
  return { programs, entries };
}
