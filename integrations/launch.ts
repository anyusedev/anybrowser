import { SERVER_NAME, SERVER_PACKAGE } from '@anybrowser/protocol/constants';

export const LAUNCH_SPEC = `${SERVER_PACKAGE}@latest`;

export const launch = { command: 'npx', args: ['-y', LAUNCH_SPEC] } as const;

export const launchCommand = [launch.command, ...launch.args].join(' ');

export const installCommand = `${launchCommand} install`;

export const mcpJsonConfig = JSON.stringify({ mcpServers: { [SERVER_NAME]: launch } }, null, 2);

export const MIN_NODE_VERSION = 20;
