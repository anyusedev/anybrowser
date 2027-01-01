import { SERVER_NAME } from '@anybrowser/protocol';
import { claudeCodeCommand } from '@anybrowser/integrations/claude-code/setup.ts';
import { launchCommand, mcpJsonConfig, MIN_NODE_VERSION } from '@anybrowser/integrations/launch.ts';

export { claudeCodeCommand } from '@anybrowser/integrations/claude-code/setup.ts';
export { claudeDesktopExtensionUrl } from '@anybrowser/integrations/claude-desktop/setup.ts';
export { cursorInstallUrl } from '@anybrowser/integrations/cursor/setup.ts';
export { LAUNCH_SPEC, mcpJsonConfig } from '@anybrowser/integrations/launch.ts';
export { vscodeInstallUrl } from '@anybrowser/integrations/vscode/setup.ts';

export const agentSetupPrompt = [
  `Add the "${SERVER_NAME}" MCP server to your own configuration so you can use my Chrome browser.`,
  `It runs locally with \`${launchCommand}\`, so it needs Node.js ${MIN_NODE_VERSION} or later.`,
  `First run \`node --version\`. If Node.js is missing or older than ${MIN_NODE_VERSION}, help me install the current LTS release (for example from https://nodejs.org or with my package manager) and check that \`npx\` works before continuing.`,
  `If you are Claude Code, run: ${claudeCodeCommand}`,
  'Otherwise, add this entry to your MCP configuration file:',
  mcpJsonConfig,
  'Then tell me whether I need to restart you before the new tools are available.',
].join('\n\n');
