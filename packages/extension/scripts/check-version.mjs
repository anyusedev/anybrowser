import { readFileSync } from 'node:fs';
import { isNewerVersion } from '../../server/src/version.ts';

const released = process.argv[2];
if (!/^v\d+\.\d+\.\d+$/.test(released ?? '')) {
  console.error('Usage: node check-version.mjs <latest release tag, such as v0.7.0>');
  process.exit(1);
}

const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf-8'));
if (!isNewerVersion(version, released)) {
  const problem = `packages/extension/package.json has version ${version}, but ${released} is already released. Raise it on main to the next release; see docs/npm-publishing.md#version-numbers.`;
  console.error(process.env.GITHUB_ACTIONS ? `::error::${problem}` : problem);
  process.exit(1);
}
console.log(`The next extension release is ${version}; the latest is ${released}.`);
