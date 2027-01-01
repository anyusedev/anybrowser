import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { chromium, type Frame, type Page } from 'playwright';
import { build } from 'vite';
import { join } from 'node:path';
import { UI_CAPABILITIES } from '../../../packages/server/src/live.ts';
import type { Agent } from '../harness.ts';

export { UI_CAPABILITIES };

const DEFAULT_POLICY =
  "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' data:; connect-src 'none'";

const PAGE = `<!doctype html><title>Test host</title>
<style>
  body { margin: 0; } main { width: 760px; margin: 0 auto; padding: 16px 0; }
  iframe { display: block; width: 100%; height: 200px; border: 0; }
  main[data-mode='fullscreen'] { width: 100vw; height: 100vh; padding: 0; }
  main[data-mode='fullscreen'] iframe { height: 100vh !important; }
</style><main><iframe sandbox="allow-scripts"></iframe></main>`;

const HOST_URL = 'http://app-host.test/';

async function pageScript(): Promise<string> {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    build: { write: false, lib: { entry: join(import.meta.dirname, 'page.ts'), formats: ['iife'], name: 'testHost' } },
  });
  const [output] = [result].flat() as { output: { code: string }[] }[];
  return output!.output[0]!.code;
}

export interface AppHost {
  page: Page;
  view: Frame;
  calls: { name: string; arguments?: Record<string, unknown> }[];
  close(): Promise<void>;
}

export interface AppHostOptions {
  theme?: 'light' | 'dark';
  deviceScaleFactor?: number;
  viewport?: { width: number; height: number };
}

export async function openInAppHost(agent: Agent, tool: string, args: Record<string, unknown> = {}, { theme = 'light', ...options }: AppHostOptions = {}): Promise<AppHost> {
  const { tools } = await agent.client.listTools();
  const ui = tools.find(({ name }) => name === tool)?._meta?.ui as { resourceUri: string } | undefined;
  if (!ui) throw new Error(`${tool} has no view.`);
  const { contents } = await agent.client.readResource({ uri: ui.resourceUri });
  const html = (contents[0] as { text: string }).text.replace('<head>', `<head><meta http-equiv="Content-Security-Policy" content="${DEFAULT_POLICY}">`);
  const result = (await agent.client.callTool({ name: tool, arguments: args })) as CallToolResult;

  const browser = await chromium.launch({ channel: 'chromium', headless: true });
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 }, colorScheme: theme, ...options });
  const calls: AppHost['calls'] = [];
  await page.exposeFunction('mcpCallTool', (params: AppHost['calls'][number]) => {
    calls.push(params);
    return agent.client.callTool(params);
  });
  await page.route(HOST_URL, (route) => route.fulfill({ contentType: 'text/html', body: PAGE }));
  await page.goto(HOST_URL);
  await page.addScriptTag({ content: await pageScript() });
  await page.evaluate(([view, shown, colours]) => (globalThis as any).showApp(view, shown, colours), [html, result, theme] as const);
  return { page, view: page.frames()[1]!, calls, close: () => browser.close() };
}
