import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FORMER_PACKAGE, MAIN_PACKAGE, programPackage, stageRelease, TARGETS, VERSION } from './packages.ts';
import { planRelease, publishedVersions } from './registry.ts';

const { publish, unknownPrograms } = await planRelease(VERSION, TARGETS.map(programPackage), [MAIN_PACKAGE, FORMER_PACKAGE], publishedVersions).catch((error: Error) => {
  console.log(`::error::${error.message}`);
  process.exit(1);
});

if (unknownPrograms.length > 0) {
  console.log(`::warning::Not on npm yet, so left out of this release: ${unknownPrograms.join(', ')}. docs/npm-publishing.md explains how to add them.`);
}
console.log(`To publish as ${VERSION}: ${publish.join(', ')}`);

if (process.argv[2] === 'publish') {
  const targets = TARGETS.filter((target) => !unknownPrograms.includes(programPackage(target)));
  const { programs, entries } = stageRelease(mkdtempSync(join(tmpdir(), 'anybrowser-npm-')), targets);
  for (const { name, directory } of [...programs, ...entries]) {
    if (publish.includes(name)) execFileSync('npm', ['publish', directory, '--provenance', '--access', 'public'], { stdio: 'inherit' });
  }
}
