import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { ClientCapabilities } from '@modelcontextprotocol/sdk/types.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { ExtensionBridge } from './bridge.ts';
import { UI_CAPABILITIES } from './live.ts';
import { createMcpServer } from './mcp.ts';
import pkg from '../package.json' with { type: 'json' };

const ARGUMENT_PLACEHOLDER = '{argument}';

async function connected(capabilities: ClientCapabilities): Promise<Client> {
  const bridge = { status: () => ({ state: 'listening', role: 'host', port: 1, browsers: [] }) } as unknown as ExtensionBridge;
  const client = new Client({ name: 'surface', version: '0.0.0' }, { capabilities });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([createMcpServer(bridge, '0.0.0').connect(serverTransport), client.connect(clientTransport)]);
  return client;
}

export async function surface() {
  const client = await connected({});
  const textOf = async (name: string, args: Record<string, string>) => {
    const { messages } = await client.getPrompt({ name, arguments: args });
    return (messages[0]!.content as { text: string }).text;
  };
  const { tools } = await client.listTools();
  const { prompts } = await client.listPrompts();
  const described = {
    instructions: client.getInstructions(),
    argumentPlaceholder: ARGUMENT_PLACEHOLDER,
    tools: tools.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations })),
    prompts: await Promise.all(
      prompts.map(async ({ name, title, description, arguments: [argument] = [] }) => ({
        name,
        title,
        description,
        argument,
        text: await textOf(name, {}),
        textWithArgument: await textOf(name, { [argument!.name]: ARGUMENT_PLACEHOLDER }),
      })),
    ),
  };
  await client.close();
  return described;
}

export async function liveSurface() {
  const client = await connected(UI_CAPABILITIES);
  const { tools } = await client.listTools();
  const { resources } = await client.listResources();
  await client.close();
  return {
    resource: resources[0]!,
    tools: tools.filter(({ _meta }) => _meta?.ui).map(({ name, title, description, inputSchema, annotations, _meta }) => ({ name, title, description, inputSchema, annotations, _meta })),
  };
}

export async function sharedSurface() {
  const { tools, ...rest } = await surface();
  return { version: pkg.version, ...rest, tools: tools.filter(({ name }) => name.startsWith('browser_')), live: await liveSurface() };
}
