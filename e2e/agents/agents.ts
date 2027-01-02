import { join } from 'node:path';
import type { ToolCall } from '../support/modelServer.ts';

export interface OwnCheck {
  args: string[];
  success: RegExp;
  startsServer: boolean;
}

export interface RealAgent {
  id: string;
  command: string;
  args?: string[];
  check?: OwnCheck;
  installPlugin?: string[];
  settings?(url: string, project: string): Record<string, string>;
  env?(url: string): Record<string, string>;
  calls?: ToolCall[];
}

export const PROMPT = 'List my browser tabs.';
const LIST_TABS = 'chrome_tabs_list';
export const listTabs: ToolCall[] = [{ tool: LIST_TABS, arguments: {} }];

const NPM_COMMANDS = join(import.meta.dirname, 'node_modules/.bin');
const PYTHON_COMMANDS = join(import.meta.dirname, '.venv/bin');
const DOWNLOADS = join(import.meta.dirname, '.downloads');

const SHARED_PLUGIN = join(import.meta.dirname, '../../integrations/agent-plugin/anybrowser');

const json = (value: unknown) => JSON.stringify(value, null, 2);

const openCodeSettings = (url: string) =>
  json({
    model: 'mock/mock',
    permission: 'allow',
    provider: {
      mock: {
        npm: '@ai-sdk/openai-compatible',
        options: { baseURL: `${url}/v1`, apiKey: 'none' },
        models: { mock: { name: 'mock', tool_call: true, limit: { context: 200_000, output: 8_000 } } },
      },
    },
  });

export const realAgents: RealAgent[] = [
  {
    id: 'claude-code',
    command: join(NPM_COMMANDS, 'claude'),
    args: ['-p', PROMPT, '--allowedTools', 'mcp__anybrowser'],
    check: { args: ['mcp', 'list'], success: /^anybrowser: .*Connected$/m, startsServer: true },
    settings: (_url, project) => ({ '.claude.json': json({ projects: { [project]: { hasTrustDialogAccepted: true } } }) }),
    env: (url) => ({ ANTHROPIC_BASE_URL: url, ANTHROPIC_API_KEY: 'none', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1' }),
    calls: [{ tool: 'ToolSearch', arguments: { query: `select:mcp__anybrowser__${LIST_TABS}`, max_results: 1 } }, ...listTabs],
  },
  {
    id: 'codex',
    command: join(NPM_COMMANDS, 'codex'),
    args: ['exec', '--skip-git-repo-check', '--dangerously-bypass-approvals-and-sandbox', PROMPT],
    check: { args: ['doctor'], success: /✓ mcp +1 server /, startsServer: false },
    settings: (url) => ({
      '.codex/config.toml': `model = "mock"\nmodel_provider = "mock"\nmcp_optional_startup_grace_ms = 30000\n\n[model_providers.mock]\nname = "mock"\nbase_url = "${url}/v1"\nwire_api = "responses"\n`,
    }),
  },
  {
    id: 'vscode',
    command: join(NPM_COMMANDS, 'copilot'),
    args: ['-p', PROMPT, '--allow-all-tools'],
    check: { args: ['mcp', 'get', 'anybrowser'], success: /^ *Status: Enabled$/m, startsServer: false },
    installPlugin: ['plugin', 'install', SHARED_PLUGIN],
    env: (url) => ({ COPILOT_PROVIDER_BASE_URL: `${url}/v1`, COPILOT_PROVIDER_API_KEY: 'none', COPILOT_MODEL: 'mock', COPILOT_OFFLINE: 'true' }),
  },
  {
    id: 'opencode',
    command: join(NPM_COMMANDS, 'opencode'),
    args: ['run', PROMPT],
    check: { args: ['mcp', 'list'], success: /✓ anybrowser connected/, startsServer: true },
    settings: (url) => ({ '.config/opencode/opencode.json': openCodeSettings(url) }),
  },
  {
    id: 'kilo',
    command: join(NPM_COMMANDS, 'kilo'),
    args: ['run', '--auto', PROMPT],
    check: { args: ['mcp', 'list'], success: /✓ anybrowser connected/, startsServer: true },
    settings: (url) => ({ '.config/kilo/kilo.json': openCodeSettings(url) }),
  },
  {
    id: 'hermes',
    command: join(PYTHON_COMMANDS, 'hermes'),
    args: ['chat', '--yolo', '-q', PROMPT],
    check: { args: ['mcp', 'test', 'anybrowser'], success: /✓ Tools discovered: \d+/, startsServer: true },
    settings: (url) => ({
      '.hermes/config.yaml': `model:\n  default: mock\n  provider: custom\n  base_url: ${url}/v1\n  api_key: none\n  context_length: 200000\n\n# Notes\n`,
    }),
    calls: [{ tool: 'tool_call', arguments: { name: `mcp__anybrowser__${LIST_TABS}`, arguments: {} } }],
  },
  {
    id: 'openclaw',
    command: join(NPM_COMMANDS, 'openclaw'),
    args: ['agent', '--local', '--agent', 'main', '--message', PROMPT],
    check: { args: ['mcp', 'doctor', '--probe'], success: /^- anybrowser: ok$/m, startsServer: true },
    installPlugin: ['plugins', 'install', '--force', '--accept-capabilities', SHARED_PLUGIN],
    settings: (url) => ({
      '.openclaw/openclaw.json': json({
        agents: { defaults: { model: { primary: 'mock/mock' } } },
        models: { providers: { mock: { baseUrl: `${url}/v1`, apiKey: 'none', api: 'openai-completions', models: [{ id: 'mock', name: 'mock', contextWindow: 200_000, maxTokens: 8_000 }] } } },
      }),
    }),
    env: () => ({ OPENCLAW_PATH_BOOTSTRAPPED: '1' }),
  },
  {
    id: 'pi',
    command: join(NPM_COMMANDS, 'pi'),
    args: ['--provider', 'mock', '--model', 'mock', '-p', PROMPT],
    check: { args: ['mcp', 'list'], success: /^anybrowser: connected, \d+ tools/m, startsServer: true },
    settings: (url) => ({
      '.pi/agent/models.json': json({ providers: { mock: { baseUrl: `${url}/v1`, api: 'openai-completions', apiKey: 'none', models: [{ id: 'mock' }] } } }),
    }),
    calls: [{ tool: 'codemode', arguments: { code: `return await tools.mcp__anybrowser__${LIST_TABS}({})` } }],
  },
  {
    id: 'cline',
    command: join(import.meta.dirname, 'node_modules/cline/bin/cline'),
    args: ['--auto-approve', 'true', PROMPT],
    check: { args: ['config', 'mcp'], success: /^ *anybrowser \[stdio\]$/m, startsServer: false },
    settings: (url) => ({
      '.cline/data/settings/providers.json': json({
        version: 1,
        lastUsedProvider: 'openai-compatible',
        modes: {},
        providers: {
          'openai-compatible': {
            settings: { provider: 'openai-compatible', apiKey: 'none', model: 'mock', baseUrl: `${url}/v1` },
            updatedAt: '2027-01-01T00:00:00.000Z',
            tokenSource: 'manual',
          },
        },
      }),
    }),
    env: () => ({ CLINE_TRUST_WORKSPACE: '1', CLINE_NO_AUTO_UPDATE: '1' }),
  },
  {
    id: 'qwen',
    command: join(NPM_COMMANDS, 'qwen'),
    args: ['--auth-type', 'openai', '-y', '-p', PROMPT],
    installPlugin: ['extensions', 'install', SHARED_PLUGIN, '--consent'],
    check: { args: ['mcp', 'list'], success: /^✓ anybrowser: .*Connected$/m, startsServer: true },
    env: (url) => ({ OPENAI_BASE_URL: `${url}/v1`, OPENAI_API_KEY: 'none', OPENAI_MODEL: 'mock' }),
    calls: [
      { tool: 'tool_search', arguments: { query: `select:mcp__anybrowser__${LIST_TABS}` } },
      { tool: 'tool_call', arguments: { name: `mcp__anybrowser__${LIST_TABS}`, arguments: {} } },
    ],
  },
  {
    id: 'kimi',
    command: join(NPM_COMMANDS, 'kimi'),
    args: ['-p', PROMPT],
    settings: (url) => ({
      '.kimi-code/config.toml': `default_model = "mock"\n\n[providers.mock]\ntype = "openai"\nbase_url = "${url}/v1"\napi_key = "none"\n\n[models.mock]\nprovider = "mock"\nmodel = "mock"\nmax_context_size = 200000\n`,
    }),
  },
  {
    id: 'gemini-cli',
    command: join(NPM_COMMANDS, 'gemini'),
    args: ['-m', 'gemini-2.5-pro', '-y', '-p', PROMPT],
    check: { args: ['mcp', 'list'], success: /^✓ anybrowser: .*Connected$/m, startsServer: true },
    settings: () => ({ '.gemini/settings.json': json({ security: { auth: { selectedType: 'gemini-api-key' } } }) }),
    env: (url) => ({ GEMINI_API_KEY: 'none', GOOGLE_GEMINI_BASE_URL: url, GEMINI_CLI_TRUST_WORKSPACE: 'true' }),
  },
  {
    id: 'cursor',
    command: join(DOWNLOADS, 'cursor/dist-package/cursor-agent'),
    check: { args: ['mcp', 'list'], success: /^anybrowser: ready$/m, startsServer: true },
  },
  {
    id: 'antigravity',
    command: join(DOWNLOADS, 'antigravity/antigravity'),
    check: { args: ['mcp', 'list'], success: /^anybrowser +stdio +enabled /m, startsServer: false },
  },
];
