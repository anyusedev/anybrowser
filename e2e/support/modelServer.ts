import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { buffer } from 'node:stream/consumers';
import { gunzipSync, zstdDecompressSync } from 'node:zlib';

export interface ToolCall {
  tool: string;
  arguments: Record<string, unknown>;
}

interface OfferedTool {
  name: string;
  namespace?: string;
}

interface Turn {
  id: string;
  call?: OfferedTool & { arguments: Record<string, unknown> };
}

interface Reply {
  whole: unknown;
  events: { event?: string; data: unknown }[];
  ending?: string;
}

export interface ModelServer {
  urlFor(agent: string): string;
  expectCalls(agent: string, calls: ToolCall[]): void;
  received(agent: string, text: string): Promise<void>;
  close(): Promise<void>;
}

const ANSWER = 'Done.';
const callId = (step: number) => `call_anybrowser_${step}`;

function offeredTools(tools: unknown, namespace?: string): OfferedTool[] {
  if (!Array.isArray(tools)) return [];
  return tools.flatMap((tool) => {
    if (tool.functionDeclarations) return offeredTools(tool.functionDeclarations);
    if (tool.type === 'namespace') return offeredTools(tool.tools, tool.name);
    const name = tool.function?.name ?? tool.name;
    return name ? [{ name, namespace }] : [];
  });
}

const replyInChatCompletions = ({ id, call }: Turn): Reply => {
  const message = call
    ? { role: 'assistant', content: null, tool_calls: [{ index: 0, id, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.arguments) } }] }
    : { role: 'assistant', content: ANSWER };
  const common = { id: 'chat', created: 1, model: 'mock' };
  const finish_reason = call ? 'tool_calls' : 'stop';
  const usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
  const chunk = { ...common, object: 'chat.completion.chunk' };
  return {
    whole: { ...common, object: 'chat.completion', choices: [{ index: 0, message, finish_reason }], usage },
    events: [
      { data: { ...chunk, choices: [{ index: 0, delta: message, finish_reason: null }] } },
      { data: { ...chunk, choices: [{ index: 0, delta: {}, finish_reason }], usage } },
    ],
    ending: 'data: [DONE]\n\n',
  };
};

const replyInResponses = ({ id, call }: Turn): Reply => {
  const item = call
    ? { type: 'function_call', id: 'item', call_id: id, name: call.name, namespace: call.namespace, arguments: JSON.stringify(call.arguments), status: 'completed' }
    : { type: 'message', id: 'item', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: ANSWER, annotations: [] }] };
  const usage = { input_tokens: 1, output_tokens: 1, total_tokens: 2, input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } };
  const response = { id: 'response', object: 'response', created_at: 1, model: 'mock', status: 'completed', output: [item], usage };
  const event = (type: string, data: object) => ({ event: type, data: { type, ...data } });
  return {
    whole: response,
    events: [
      event('response.created', { response: { ...response, status: 'in_progress', output: [] } }),
      event('response.output_item.added', { output_index: 0, item }),
      event('response.output_item.done', { output_index: 0, item }),
      event('response.completed', { response }),
    ],
  };
};

const replyInMessages = ({ id, call }: Turn): Reply => {
  const block = call ? { type: 'tool_use', id, name: call.name, input: call.arguments } : { type: 'text', text: ANSWER };
  const emptyBlock = call ? { ...block, input: {} } : { type: 'text', text: '' };
  const delta = call ? { type: 'input_json_delta', partial_json: JSON.stringify(call.arguments) } : { type: 'text_delta', text: ANSWER };
  const stop = { stop_reason: call ? 'tool_use' : 'end_turn', stop_sequence: null };
  const usage = { input_tokens: 1, output_tokens: 1 };
  const message = { id: 'message', type: 'message', role: 'assistant', model: 'mock', content: [block], ...stop, usage };
  const event = (type: string, data: object = {}) => ({ event: type, data: { type, ...data } });
  return {
    whole: message,
    events: [
      event('message_start', { message: { ...message, content: [], stop_reason: null } }),
      event('content_block_start', { index: 0, content_block: emptyBlock }),
      event('content_block_delta', { index: 0, delta }),
      event('content_block_stop', { index: 0 }),
      event('message_delta', { delta: stop, usage }),
      event('message_stop'),
    ],
  };
};

const replyInGemini = ({ id, call }: Turn): Reply => {
  const part = call ? { functionCall: { id, name: call.name, args: call.arguments } } : { text: ANSWER };
  const whole = {
    candidates: [{ index: 0, content: { role: 'model', parts: [part] }, finishReason: 'STOP' }],
    usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1, totalTokenCount: 2 },
  };
  return { whole, events: [{ data: whole }] };
};

const dialects: [RegExp, (turn: Turn) => Reply][] = [
  [/\/chat\/completions$/, replyInChatCompletions],
  [/\/responses$/, replyInResponses],
  [/\/messages$/, replyInMessages],
  [/generateContent$/i, replyInGemini],
];

async function bodyOf(request: IncomingMessage): Promise<string> {
  const body = await buffer(request);
  const encoding = request.headers['content-encoding'];
  if (encoding === 'gzip') return gunzipSync(body).toString();
  if (encoding === 'zstd') return zstdDecompressSync(body).toString();
  return body.toString();
}

function send(response: ServerResponse, { whole, events, ending = '' }: Reply, isStream: boolean) {
  if (!isStream) {
    response.setHeader('content-type', 'application/json').end(JSON.stringify(whole));
    return;
  }
  const lines = events.map(({ event, data }) => `${event ? `event: ${event}\n` : ''}data: ${JSON.stringify(data)}\n\n`);
  response.setHeader('content-type', 'text/event-stream').end(lines.join('') + ending);
}

function nextCall(body: string, tools: OfferedTool[], calls: ToolCall[]): Turn {
  const step = calls.findIndex((_call, index) => !body.includes(callId(index)));
  const next = calls[step];
  const offered = next && tools.find(({ name }) => name.endsWith(next.tool));
  return { id: callId(step), call: offered && { ...offered, arguments: next.arguments } };
}

export async function startModelServer(): Promise<ModelServer> {
  const expected = new Map<string, ToolCall[]>();
  const waiting: { agent: string; text: string; done(): void }[] = [];

  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url ?? '/', 'http://localhost');
    const agent = pathname.split('/')[1] ?? '';
    const reply = dialects.find(([path]) => path.test(pathname))?.[1];
    if (request.method !== 'POST' || !reply) {
      response.setHeader('content-type', 'application/json').end(JSON.stringify({ object: 'list', data: [{ id: 'mock', object: 'model' }] }));
      return;
    }
    const body = await bodyOf(request);
    waiting.filter((wait) => wait.agent === agent && body.includes(wait.text)).forEach(({ done }) => done());
    const { tools, stream } = JSON.parse(body);
    send(response, reply(nextCall(body, offeredTools(tools), expected.get(agent) ?? [])), stream === true || pathname.includes(':stream'));
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  const { port } = server.address() as AddressInfo;

  return {
    urlFor: (agent) => `http://127.0.0.1:${port}/${agent}`,
    expectCalls: (agent, calls) => void expected.set(agent, calls),
    received: (agent, text) => new Promise((done) => waiting.push({ agent, text, done })),
    close: () =>
      new Promise((done) => {
        server.close(() => done());
        server.closeAllConnections();
      }),
  };
}
