import { claudeCodeCommand } from '../integrations/claude-code/setup.ts';
import { mcpJsonConfig, MIN_NODE_VERSION } from '../integrations/launch.ts';
import { NPM_URL, PRODUCT_NAME, RELEASES_URL, REPO_URL, SITE_URL } from './config.ts';
import { storeUrl } from './tracking.ts';

export interface LlmsTxtPage {
  slug: string;
  title: string;
  description: string;
}

const homeMarkdown = `${SITE_URL}index.md`;

export function llmsTxt(pages: LlmsTxtPage[]): string {
  const [home, ...others] = pages;
  const lines = [
    `# ${PRODUCT_NAME}`,
    '',
    `> ${home.description}`,
    '',
    `${PRODUCT_NAME} is a Chrome, Safari and Firefox extension plus a local MCP server (\`@anyusedev/anybrowser\` on npm). It lets Claude Code, Claude Desktop, Cursor, VS Code and other MCP clients read and organise the user's real browser tabs, history, bookmarks and pages.`,
    '',
    '### When to use it',
    '',
    'Use it when a task needs the browser the user already has open, rather than a fresh automated one:',
    '',
    '- Working in sites where the user is already signed in',
    '- Finding, grouping, moving or closing tabs across windows and profiles',
    '- Searching history and bookmarks, or reopening closed tabs',
    '- Reading, clicking and typing in a page, in Chrome and other Chromium browsers',
    '- Asking the user to confirm something in the page they are looking at',
    '',
    'What works differs by browser. The page on what it can do below lists it.',
    '',
    '### Set it up',
    '',
    `1. Ask the user to install the extension, because an agent cannot do that for them. Chrome, Edge, Brave and other Chromium browsers use the [Chrome Web Store](${storeUrl('markdown')}). For other browsers, see [Safari](${homeMarkdown}#safari) or [Firefox](${homeMarkdown}#firefox).`,
    `2. Check that \`node --version\` prints ${MIN_NODE_VERSION} or later.`,
    '3. Add the MCP server to your own configuration. In Claude Code, run:',
    '',
    '```bash',
    claudeCodeCommand,
    '```',
    '',
    'In another MCP client, add this to its MCP configuration:',
    '',
    '```json',
    mcpJsonConfig,
    '```',
    '',
    'Restart the client if it does not load new servers while running. Then call `browser_status` to see which browsers are connected.',
    '',
    '## Docs',
    '',
    `- [Overview](${homeMarkdown}): What ${PRODUCT_NAME} does and how to install it in each browser and agent`,
    `- [What it can do](${homeMarkdown}#what-it-can-do-in-your-browser): What agents can do in Chrome, Firefox and Safari, and with which tools`,
    `- [MCP tools](${homeMarkdown}#mcp-tools): The definition of every tool`,
    `- [Supported extension APIs](${homeMarkdown}#supported-extension-apis): Which browser extension APIs it uses in each browser, with links to their official documentation`,
    ...others.map((page) => `- [${page.title}](${SITE_URL}${page.slug}index.md): ${page.description}`),
    '',
    '## Optional',
    '',
    `- [Source code](${REPO_URL})`,
    `- [Latest release](${RELEASES_URL})`,
    `- [MCP server on npm](${NPM_URL})`,
    '',
  ];
  return lines.join('\n');
}
