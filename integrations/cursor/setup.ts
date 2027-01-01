import { SERVER_NAME } from '@anybrowser/protocol';
import { launch } from '../launch.ts';

export const cursorInstallUrl = (): string => {
  const config = btoa(JSON.stringify(launch));
  return `cursor://anysphere.cursor-deeplink/mcp/install?name=${encodeURIComponent(SERVER_NAME)}&config=${encodeURIComponent(config)}`;
};
