import { describe, expect, it } from 'vitest';
import { agentSetupPrompt, claudeCodeCommand, claudeDesktopExtensionUrl, cursorInstallUrl, mcpJsonConfig, vscodeInstallUrl } from './install.ts';

describe('install snippets', () => {
  it('builds the Claude Code command', () => {
    expect(claudeCodeCommand).toBe('claude mcp add anybrowser -- npx -y agent-browser-bridge-mcp@latest');
  });

  it('builds a standard mcpServers config', () => {
    expect(JSON.parse(mcpJsonConfig)).toEqual({
      mcpServers: { anybrowser: { command: 'npx', args: ['-y', 'agent-browser-bridge-mcp@latest'] } },
    });
  });

  it('encodes the Cursor deeplink config as base64 JSON', () => {
    const url = new URL(cursorInstallUrl());
    expect(url.protocol).toBe('cursor:');
    expect(url.searchParams.get('name')).toBe('anybrowser');
    expect(JSON.parse(atob(url.searchParams.get('config')!))).toEqual({ command: 'npx', args: ['-y', 'agent-browser-bridge-mcp@latest'] });
  });

  it('encodes the VS Code install link as URL-encoded JSON', () => {
    const url = vscodeInstallUrl();
    expect(url.startsWith('vscode:mcp/install?')).toBe(true);
    expect(JSON.parse(decodeURIComponent(url.split('?')[1]))).toEqual({
      name: 'anybrowser',
      command: 'npx',
      args: ['-y', 'agent-browser-bridge-mcp@latest'],
    });
  });

  it('links to the Claude Desktop extension in the latest release', () => {
    expect(claudeDesktopExtensionUrl).toMatch(/\/releases\/latest\/download\/agent-browser-bridge\.mcpb$/);
  });

  it('includes every install method in the agent setup prompt', () => {
    expect(agentSetupPrompt).toContain('anybrowser');
    expect(agentSetupPrompt).toContain(claudeCodeCommand);
    expect(agentSetupPrompt).toContain(mcpJsonConfig);
    expect(agentSetupPrompt).toContain('node --version');
  });
});
