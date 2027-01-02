import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { releaseVersionProblem } from './releaseVersion.ts';

const packagesDir = resolve(import.meta.dirname, '../../../packages');
const versionOf = (name: string): string => JSON.parse(readFileSync(resolve(packagesDir, name, 'package.json'), 'utf8')).version;

const version = versionOf('extension');
const problem = releaseVersionProblem(version, versionOf('server'));
if (problem) {
  console.error(process.env.GITHUB_ACTIONS ? `::error::${problem}` : problem);
  process.exit(1);
}
console.log(`The extension and its Claude Desktop extension are both ${version}.`);
