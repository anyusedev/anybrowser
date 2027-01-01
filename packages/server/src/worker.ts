import { homedir } from 'node:os';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { DEFAULT_PORT, type AgentProject } from '@anybrowser/protocol';
import { ExtensionBridge } from './bridge.ts';
import { createMcpServer } from './mcp.ts';
import { loadSecret } from './secret.ts';
import { projectFromPath, sessionIdentity, trackProject } from './session.ts';
import pkg from '../package.json' with { type: 'json' };

const log = (msg: string) => process.stderr.write(`[anybrowser] ${msg}\n`);

const TAKES_OVER_SESSION = new Set(['update', 'restart']);
const TAKE_OVER_GRACE_MS = 10_000;
const describe = (reason: unknown) => (reason instanceof Error ? (reason.stack ?? reason.message) : String(reason));

function keepRunningOnErrors() {
  process.on('uncaughtException', (err) => log(`Unexpected error, still running: ${describe(err)}`));
  process.on('unhandledRejection', (reason) => log(`Unhandled rejection, still running: ${describe(reason)}`));
}

function secretIfReadable(): string | undefined {
  try {
    return loadSecret();
  } catch (err) {
    log(`Could not read the secret that agent sessions share: ${describe(err)}`);
    return undefined;
  }
}

export async function runWorker() {
  keepRunningOnErrors();
  const port = Number(process.env.AGENT_BROWSER_BRIDGE_PORT ?? DEFAULT_PORT);
  const { sessionId, startedAt } = sessionIdentity(process.env);
  const home = homedir();
  let project: AgentProject | undefined = projectFromPath(process.cwd(), home);
  const bridge = new ExtensionBridge({
    port,
    extensionId: process.env.AGENT_BROWSER_BRIDGE_EXTENSION_ID || undefined,
    ...(TAKES_OVER_SESSION.has(process.env.AGENT_BROWSER_BRIDGE_WORKER_REASON ?? '') && { startupGraceMs: TAKE_OVER_GRACE_MS }),
    log,
    version: pkg.version,
    secret: secretIfReadable(),
    agentInfo: () => {
      const client = server.server.getClientVersion();
      return {
        serverVersion: pkg.version,
        client: client ? { name: client.name, version: client.version } : null,
        sessionId,
        startedAt,
        ...(project && { project }),
      };
    },
  });

  const server = createMcpServer(bridge, pkg.version);
  const refreshProject = trackProject(server.server, home, (found) => {
    project = found;
    bridge.agentChanged();
  });
  const offerLiveView = server.server.oninitialized;
  server.server.oninitialized = () => {
    offerLiveView?.();
    bridge.agentChanged();
    void refreshProject();
  };

  try {
    await bridge.start();
  } catch (err) {
    log(err instanceof Error ? err.message : String(err));
  }

  await server.connect(new StdioServerTransport());

  const shutdown = async () => {
    await bridge.stop();
    process.exit(0);
  };
  process.stdin.on('close', shutdown);
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
