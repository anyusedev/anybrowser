import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { argv, exit, platform } from 'node:process';
import { createTestBridge } from '../support/harness.ts';
import { MANUAL_PORT, connectAgentCommand } from './agent.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const BUILD_SAFARI = join(ROOT, 'packages/extension/scripts/build-safari.mjs');
const MANUAL_DIR = join(ROOT, '.manual/safari');
const EXTENSION_DIR = join(MANUAL_DIR, 'extension');
const PROJECT_DIR = join(MANUAL_DIR, 'project');
const BUILD_DIR = join(MANUAL_DIR, 'build');
const APP_NAME = 'anybrowser manual';
const BUNDLE_IDENTIFIER = 'dev.anyuse.anybrowser.manual';
const APP = join(BUILD_DIR, 'Build/Products/Debug', `${APP_NAME}.app`);
const EXTENSION = join(APP, 'Contents/PlugIns', `${APP_NAME} Extension.appex`);

function fail(message: string): never {
  console.error(message);
  exit(1);
}

function run(command: string, args: string[]) {
  execFileSync(command, args, { stdio: 'inherit' });
}

function developmentIdentity(): string | undefined {
  const identities = execFileSync('security', ['find-identity', '-v', '-p', 'codesigning'], { encoding: 'utf-8' });
  return /([0-9A-F]{40}) "Apple Development: /.exec(identities)?.[1];
}

function builtIdentifier(): string | undefined {
  if (!existsSync(APP)) return undefined;
  return execFileSync('plutil', ['-extract', 'CFBundleIdentifier', 'raw', join(APP, 'Contents/Info.plist')], { encoding: 'utf-8' }).trim();
}

function removeApp() {
  if (existsSync(EXTENSION)) run('pluginkit', ['-r', EXTENSION]);
  rmSync(MANUAL_DIR, { recursive: true, force: true });
}

if (platform !== 'darwin') fail('Safari can only be set up on a Mac with Xcode installed.');

if (argv.includes('--remove')) {
  removeApp();
  console.log('Removed the manual Safari app. Quit and reopen Safari if it still lists the extension.');
  exit();
}

const previousIdentifier = builtIdentifier();
if (previousIdentifier && previousIdentifier !== BUNDLE_IDENTIFIER) {
  console.log(`Removing the earlier build, which used the identifier ${previousIdentifier}.`);
  removeApp();
}

await createTestBridge({ port: MANUAL_PORT, extensionDir: EXTENSION_DIR });
run('node', [
  BUILD_SAFARI,
  '--no-open',
  '--extension-dir',
  EXTENSION_DIR,
  '--project-location',
  PROJECT_DIR,
  '--app-name',
  APP_NAME,
  '--bundle-identifier',
  BUNDLE_IDENTIFIER,
]);

const project = readdirSync(PROJECT_DIR, { recursive: true }).map(String).find((path) => path.endsWith('.xcodeproj'));
if (!project) fail(`No Xcode project was created under ${PROJECT_DIR}.`);

const identity = developmentIdentity();
run('xcodebuild', [
  '-quiet',
  '-project',
  join(PROJECT_DIR, project),
  '-scheme',
  APP_NAME,
  '-configuration',
  'Debug',
  '-derivedDataPath',
  BUILD_DIR,
  'CODE_SIGN_STYLE=Manual',
  `CODE_SIGN_IDENTITY=${identity ?? '-'}`,
  'build',
]);
if (!existsSync(EXTENSION)) fail(`The build did not create ${EXTENSION}.`);
run('pluginkit', ['-a', EXTENSION]);
run('open', [APP]);

const unsignedSteps = `  - In Safari, turn on Settings > Advanced > Show features for web developers.
  - Choose Develop > Allow Unsigned Extensions and enter your password. Safari turns this off again when it quits.
`;

console.log(`
The app "${APP_NAME}" is open. It holds this checkout's extension, connecting only to port ${MANUAL_PORT}.
${identity ? 'It is signed with your Apple Development certificate.' : 'It is not signed with a certificate, because this Mac has no Apple Development certificate.'}

Finish the setup in Safari:

${identity ? '' : unsignedSteps}  - Click the button in the app's window to open Safari's extension settings.
  - Turn on anybrowser and allow it on every website, so that it can read tab titles and URLs.

Point an agent at the same port, for example:

  ${connectAgentCommand}

To remove the extension from Safari again, run: npm run e2e:manual:safari:remove
`);
