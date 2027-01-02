import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { ClientCapabilities } from '@modelcontextprotocol/sdk/types.js';
import { getDefaultEnvironment, StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { chromium, type BrowserContext } from 'playwright';
import { build } from 'vite';
import { DEFAULT_PORT } from '../../packages/protocol/src/constants.ts';
import { STATUS_TOOL } from '../../packages/protocol/src/tools.ts';
import { isNewerVersion } from '../../packages/server/src/version.ts';

const ROOT = resolve(import.meta.dirname, '../..');
const EXTENSION_ROOT = join(ROOT, 'packages/extension');
const BUILT_EXTENSION_DIST = join(EXTENSION_ROOT, 'dist');
const RELEASED_EXTENSION_DIST = process.env.E2E_EXTENSION_DIST;
export const EXTENSION_DIST = resolve(ROOT, RELEASED_EXTENSION_DIST ?? BUILT_EXTENSION_DIST);
export const BUILT_SERVER_ENTRY = resolve(ROOT, process.env.E2E_BUILT_SERVER_ENTRY ?? 'packages/server/dist/index.js');
export const SERVER_ENTRY = resolve(ROOT, process.env.E2E_SERVER_ENTRY ?? BUILT_SERVER_ENTRY);
export const SERVER_RUNS_LAUNCHER = process.env.E2E_SERVER_ENTRY === undefined;
const isScript = (entry: string) => entry.endsWith('.js');
export const SESSIONS_SHARE_A_SERVER = !isScript(SERVER_ENTRY);
const FIXTURES = join(import.meta.dirname, 'fixtures');
const CONNECT_TIMEOUT_MS = 30_000;
export const LOCAL_ONLY = '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1';

const versionIn = (path: string): string => JSON.parse(readFileSync(path, 'utf-8')).version;

export const BUILT_EXTENSION_VERSION = versionIn(join(EXTENSION_ROOT, 'package.json'));
export const RELEASED_EXTENSION_VERSION = RELEASED_EXTENSION_DIST && versionIn(join(EXTENSION_DIST, 'manifest.json'));
export const RELEASED_SERVER_VERSION = process.env.E2E_SERVER_VERSION;
export const EXTENSION_VERSION = RELEASED_EXTENSION_VERSION ?? BUILT_EXTENSION_VERSION;

const isBefore = (released: string | undefined, version: string) => released !== undefined && isNewerVersion(version, released);
export const extensionIsBefore = (version: string) => isBefore(RELEASED_EXTENSION_VERSION, version);
export const serverIsBefore = (version: string) => isBefore(RELEASED_SERVER_VERSION, version);

interface ToolContent {
  type: string;
  text?: string;
  data?: string;
  mimeType?: string;
}

export interface ToolResult {
  isError: boolean;
  content: ToolContent[];
  text: string;
}

export interface Tab {
  id: number;
  windowId: number;
  index: number;
  title: string;
  url: string;
  groupId: number | null;
  pinned: boolean;
  active: boolean;
  loaded?: boolean;
}

export interface TabGroup {
  id: number;
  windowId: number;
  title: string;
  color: string;
  collapsed: boolean;
  tabIds: number[];
}

export interface BridgeStatus {
  state: string;
  role: string;
  port: number;
  browsers: Array<{ browser: string; label?: string; instanceId?: string; extensionVersion: string; protocolVersion: number; userAgent: string }>;
}

export interface Agent {
  client: Client;
  raw(name: string, args?: Record<string, unknown>): Promise<ToolResult>;
  call<T = unknown>(name: string, args?: Record<string, unknown>): Promise<T>;
  text(name: string, args?: Record<string, unknown>): Promise<string>;
  waitUntilConnected(): Promise<BridgeStatus>;
  serverPid(): number | null;
  close(): Promise<void>;
}

export const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

export function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const server = createNetServer();
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => done(port));
    });
  });
}

function requireBuild() {
  for (const path of [join(EXTENSION_DIST, 'manifest.json'), SERVER_ENTRY]) {
    if (!existsSync(path)) throw new Error(`Missing ${path}. Run "npm run build" first, or use "npm run test:e2e" or "npm run test:e2e:mcpb".`);
  }
}

export interface TestBridge {
  port: number;
  extensionDir: string;
}

const TEST_BRIDGES_ENV = 'E2E_TEST_BRIDGES';

function requireOnlyTestPort({ port, extensionDir }: TestBridge) {
  const background = readFileSync(join(extensionDir, 'background.js'), 'utf-8');
  if (port === DEFAULT_PORT || !background.includes(String(port)) || background.includes(String(DEFAULT_PORT))) {
    throw new Error(`The test extension in ${extensionDir} does not connect only to port ${port}.`);
  }
}

async function freeTestPort(taken: number[] = []): Promise<number> {
  let port = await freePort();
  while (port === DEFAULT_PORT || taken.includes(port)) port = await freePort();
  return port;
}

function replaceReleasedPort(extensionDir: string, port: number) {
  const path = join(extensionDir, 'background.js');
  const background = readFileSync(path, 'utf-8');
  const occurrences = background.split(String(DEFAULT_PORT)).length - 1;
  if (occurrences !== 1) throw new Error(`Expected the port ${DEFAULT_PORT} once in ${path}, found it ${occurrences} times.`);
  writeFileSync(path, background.replace(String(DEFAULT_PORT), String(port)));
}

async function buildBackgroundForPort(extensionDir: string, port: number, extensionRoot = EXTENSION_ROOT, anyuseUrl?: string) {
  await build({
    configFile: join(extensionRoot, 'vite.background.config.ts'),
    root: extensionRoot,
    logLevel: 'error',
    build: { outDir: extensionDir },
    define: {
      'import.meta.env.VITE_BRIDGE_PORT': JSON.stringify(String(port)),
      ...(anyuseUrl && { 'import.meta.env.VITE_ANYUSE_URL': JSON.stringify(anyuseUrl) }),
    },
  });
}

async function copyExtensionForPort({ port, extensionDir }: TestBridge, source: string) {
  rmSync(extensionDir, { recursive: true, force: true });
  cpSync(source, extensionDir, { recursive: true });
  if (source === BUILT_EXTENSION_DIST) await buildBackgroundForPort(extensionDir, port);
  else replaceReleasedPort(extensionDir, port);
  requireOnlyTestPort({ port, extensionDir });
}

export async function useChangedExtension(extensionRoot: string): Promise<() => Promise<void>> {
  const bridge = await testBridge();
  await copyExtensionForPort(bridge, BUILT_EXTENSION_DIST);
  await buildBackgroundForPort(bridge.extensionDir, bridge.port, extensionRoot);
  requireOnlyTestPort(bridge);
  return () => copyExtensionForPort(bridge, EXTENSION_DIST);
}

export async function createExtensionForAnyuse(anyuseUrl: string): Promise<TestBridge> {
  const bridge = await createTestBridge();
  await buildBackgroundForPort(bridge.extensionDir, bridge.port, EXTENSION_ROOT, anyuseUrl);
  return bridge;
}

export const updateToBuiltExtension = (bridge: TestBridge) => copyExtensionForPort(bridge, BUILT_EXTENSION_DIST);

export async function createTestBridge(options: Partial<TestBridge> = {}): Promise<TestBridge> {
  requireBuild();
  const port = options.port ?? (await freeTestPort());
  const extensionDir = options.extensionDir ?? mkdtempSync(join(tmpdir(), 'anybrowser-e2e-extension-'));
  const bridge = { port, extensionDir };
  try {
    await copyExtensionForPort(bridge, EXTENSION_DIST);
    return bridge;
  } catch (error) {
    removeTestBridge(bridge);
    throw error;
  }
}

export function removeTestBridge({ extensionDir }: TestBridge) {
  rmSync(extensionDir, { recursive: true, force: true });
}

export async function createTestBridges(count: number): Promise<TestBridge[]> {
  const bridges: TestBridge[] = [];
  try {
    while (bridges.length < count) {
      const port = await freeTestPort(bridges.map((bridge) => bridge.port));
      bridges.push(await createTestBridge({ port }));
    }
    return bridges;
  } catch (error) {
    bridges.forEach(removeTestBridge);
    throw error;
  }
}

export function shareTestBridges(bridges: TestBridge[]) {
  process.env[TEST_BRIDGES_ENV] = JSON.stringify(bridges);
}

function sharedTestBridge(): TestBridge | undefined {
  const shared = process.env[TEST_BRIDGES_ENV];
  if (!shared) return undefined;
  const worker = Number(process.env.VITEST_POOL_ID);
  const bridge = (JSON.parse(shared) as TestBridge[])[worker - 1];
  if (!bridge) throw new Error(`The run has no test copy of the extension for Vitest worker ${process.env.VITEST_POOL_ID}.`);
  return bridge;
}

async function ownTestBridge(): Promise<TestBridge> {
  const bridge = await createTestBridge();
  process.once('exit', () => removeTestBridge(bridge));
  return bridge;
}

async function resolveTestBridge(): Promise<TestBridge> {
  requireBuild();
  const shared = sharedTestBridge();
  if (!shared) return ownTestBridge();
  requireOnlyTestPort(shared);
  return shared;
}

let testBridgePromise: Promise<TestBridge> | undefined;

export function testBridge(): Promise<TestBridge> {
  testBridgePromise ??= resolveTestBridge();
  return testBridgePromise;
}

export interface ServerProcess {
  entry: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
}

export const withoutInstanceLine = (content: ToolContent[]) => content.filter(({ text }) => !text?.startsWith('Browser instance: '));

const SHARED_SERVER_DIR_ENV = 'E2E_SHARED_SERVER_DIR';

export const createSharedServerDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'anybrowser-e2e-server-'));
  process.env[SHARED_SERVER_DIR_ENV] = dir;
  return dir;
};

const sharedServerDir = () => process.env[SHARED_SERVER_DIR_ENV] ?? createSharedServerDir();
const sharedServerEnv = (dir = sharedServerDir()) => ({
  AGENT_BROWSER_BRIDGE_DIR: dir,
  AGENT_BROWSER_BRIDGE_IDLE_SECONDS: '1',
});

export async function sharedServerPid(): Promise<number> {
  const { port } = await testBridge();
  const log = readFileSync(join(process.env[SHARED_SERVER_DIR_ENV]!, `server-${port}.log`), 'utf-8');
  const pid = log.match(/ is running in process \d+/g)?.at(-1)?.split(' ').at(-1);
  if (!pid) throw new Error('The shared server has not started');
  return Number(pid);
}

export const withoutLauncher = (entry: string, dir?: string): ServerProcess => ({ entry, env: isScript(entry) ? { AGENT_BROWSER_BRIDGE_WORKER: '1' } : sharedServerEnv(dir) });

export const builtServer = withoutLauncher(BUILT_SERVER_ENTRY);
export const serverUnderTest: ServerProcess = SERVER_RUNS_LAUNCHER ? { entry: SERVER_ENTRY } : withoutLauncher(SERVER_ENTRY);

export async function startAgent(name = 'e2e', version = '0.0.0', server = serverUnderTest, capabilities: ClientCapabilities = {}): Promise<Agent> {
  const { port } = await testBridge();
  const client = new Client({ name, version }, { capabilities });
  const transport = new StdioClientTransport({
    ...(isScript(server.entry) ? { command: process.execPath, args: [server.entry, ...(server.args ?? [])] } : { command: server.entry, args: server.args ?? [] }),
    env: { ...getDefaultEnvironment(), AGENT_BROWSER_BRIDGE_PORT: String(port), AGENT_BROWSER_BRIDGE_DIR: sharedServerDir(), ...server.env },
    cwd: server.cwd,
    stderr: 'ignore',
  });
  await client.connect(transport);

  const raw = async (tool: string, args: Record<string, unknown> = {}): Promise<ToolResult> => {
    const result = await client.callTool({ name: tool, arguments: args });
    const content = result.content as ToolContent[];
    return { isError: result.isError === true, content, text: content.map((c) => c.text ?? '').join('') };
  };
  const text = async (tool: string, args?: Record<string, unknown>) => {
    const result = await raw(tool, args);
    if (result.isError) throw new Error(`${tool} failed: ${result.text}`);
    return withoutInstanceLine(result.content)[0]?.text ?? '';
  };
  const call = async <T>(tool: string, args?: Record<string, unknown>) => JSON.parse(await text(tool, args)) as T;
  const waitUntilConnected = async () => {
    const deadline = Date.now() + CONNECT_TIMEOUT_MS;
    for (;;) {
      const status = await call<BridgeStatus>(STATUS_TOOL);
      if (status.state === 'connected') return status;
      if (Date.now() > deadline) throw new Error(`Extension did not connect: ${JSON.stringify(status)}`);
      await sleep(100);
    }
  };

  return { client, raw, call, text, waitUntilConnected, serverPid: () => transport.pid, close: () => client.close() };
}

export function serveFixtures(): Promise<Server> {
  const server = createServer((request, response) => {
    const name = new URL(request.url ?? '/', 'http://localhost').pathname.replace(/^\/+/, '');
    const path = join(FIXTURES, name);
    if (!/^[\w-]+\.html$/.test(name) || !existsSync(path)) {
      response.writeHead(404).end('Not found');
      return;
    }
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }).end(readFileSync(path));
  });
  return new Promise((done) => server.listen(0, '127.0.0.1', () => done(server)));
}

export interface BrowserProfile {
  context: BrowserContext;
  close(): Promise<void>;
}

export interface Harness {
  agent: Agent;
  context: BrowserContext;
  extensionId: string;
  fixture(name: string): string;
  openFixture(name: string): Promise<Tab>;
  restartAgent(): Promise<Agent>;
  openAnotherProfile(): Promise<BrowserProfile>;
  close(): Promise<void>;
}

export interface HarnessOptions {
  locale?: string;
  deviceScaleFactor?: number;
  colorScheme?: 'light' | 'dark';
  agentName?: string;
  agentVersion?: string;
  server?: ServerProcess;
  capabilities?: ClientCapabilities;
}

export const removeProfile = (profile: string) => rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });

export const createProfile = () => mkdtempSync(join(tmpdir(), 'anybrowser-e2e-'));

export const launchChromium = (profile: string, extensionDir: string, options: HarnessOptions = {}): Promise<BrowserContext> =>
  chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    locale: options.locale,
    deviceScaleFactor: options.deviceScaleFactor,
    colorScheme: options.colorScheme,
    args: [
      `--disable-extensions-except=${extensionDir}`,
      `--load-extension=${extensionDir}`,
      LOCAL_ONLY,
      '--enable-features=WebMCP',
      '--enable-unsafe-extension-debugging',
      ...(options.locale ? [`--lang=${options.locale}`] : []),
    ],
  });

async function launchProfile(extensionDir: string, options: HarnessOptions): Promise<BrowserProfile> {
  const profile = createProfile();
  try {
    const context = await launchChromium(profile, extensionDir, options);
    return {
      context,
      async close() {
        await context.close().catch(() => {});
        removeProfile(profile);
      },
    };
  } catch (error) {
    removeProfile(profile);
    throw error;
  }
}

export async function startHarness(options: HarnessOptions = {}): Promise<Harness> {
  const { extensionDir } = await testBridge();

  const fixtures = await serveFixtures();
  const fixturePort = (fixtures.address() as { port: number }).port;
  let agent: Agent | undefined;
  let main: BrowserProfile | undefined;
  const extra: BrowserProfile[] = [];
  const close = async () => {
    await agent?.close().catch(() => {});
    for (const profile of [...extra, ...(main ? [main] : [])]) await profile.close();
    await new Promise((done) => fixtures.close(done));
  };

  try {
    const launchAgent = () => startAgent(options.agentName, options.agentVersion, options.server, options.capabilities);
    agent = await launchAgent();
    main = await launchProfile(extensionDir, options);
    const { context } = main;
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const extensionId = new URL(worker.url()).host;
    await agent.waitUntilConnected();

    const fixture = (name: string) => `http://127.0.0.1:${fixturePort}/${name}`;
    let current = agent;
    agent = undefined;
    const browser = context;

    return {
      get agent() {
        return current;
      },
      context: browser,
      extensionId,
      fixture,
      openFixture: (name) => current.call<Tab>('chrome_tabs_create', { url: fixture(name) }),
      async restartAgent() {
        await current.close();
        current = await launchAgent();
        return current;
      },
      async openAnotherProfile() {
        const profile = await launchProfile(extensionDir, options);
        extra.push(profile);
        return profile;
      },
      async close() {
        await current.close().catch(() => {});
        await close();
      },
    };
  } catch (error) {
    await close();
    throw error;
  }
}

export function refOf(snapshot: string, pattern: RegExp): string {
  const line = snapshot.split('\n').find((candidate) => pattern.test(candidate));
  const ref = line?.match(/\[ref=(e\d+)\]/)?.[1];
  if (!ref) throw new Error(`No element matching ${pattern} in snapshot:\n${snapshot}`);
  return ref;
}
