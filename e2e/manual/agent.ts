import { resolve } from 'node:path';

const SERVER_ENTRY = resolve(import.meta.dirname, '../../packages/server/dist/index.js');

export const MANUAL_PORT = 17374;
export const connectAgentCommand = `claude mcp add anybrowser-dev -e AGENT_BROWSER_BRIDGE_PORT=${MANUAL_PORT} -e AGENT_BROWSER_BRIDGE_WORKER=1 -- node ${SERVER_ENTRY}`;
