import { SERVER_NAME } from '@anybrowser/protocol';
import { launch } from '../launch.ts';

export const vscodeInstallUrl = (): string =>
  `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: SERVER_NAME, ...launch }))}`;
