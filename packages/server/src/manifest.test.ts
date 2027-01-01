import { expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { manifest } from '../../protocol/src/manifest.ts';
import type { ExtensionBridge } from './bridge.ts';
import { createMcpServer } from './mcp.ts';

it('gives the Go server the same browser tools as this one offers', async () => {
  const bridge = { status: () => ({ state: 'listening', role: 'host', port: 1, browsers: [] }) } as unknown as ExtensionBridge;
  const client = new Client({ name: 'manifest-test', version: '0.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await Promise.all([createMcpServer(bridge, '1.2.3').connect(serverTransport), client.connect(clientTransport)]);
  const { tools } = await client.listTools();
  const offered = tools.filter(({ name }) => !name.startsWith('browser_')).map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations }));
  const exported = manifest().tools.map(({ name, title, description, inputSchema, annotations }) => ({ name, title, description, inputSchema, annotations }));
  expect(JSON.parse(JSON.stringify(exported))).toEqual(offered);
  await client.close();
});
