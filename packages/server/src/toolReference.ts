import {
  ASK_USER_TOOL,
  browserApis,
  browserLabels,
  browsers,
  browserSupports,
  browserTool,
  browserToolName,
  CHAT_RECEIVE_TOOL,
  CHAT_SEND_TOOL,
  IDENTIFY_INSTANCES_TOOL,
  listOf,
  NAME_INSTANCE_TOOL,
  STATUS_TOOL,
  toolOutput,
  WATCH_TOOL,
  type Browser,
  type Method,
} from '@anybrowser/protocol';
import type { liveSurface, surface } from './surface.ts';

type Surface = Pick<Awaited<ReturnType<typeof surface>>, 'tools' | 'prompts'> & { live: Awaited<ReturnType<typeof liveSurface>> };
type Tool = Surface['tools'][number];

interface Schema {
  type?: string;
  description?: string;
  default?: unknown;
  enum?: string[];
  anyOf?: Schema[];
  items?: Schema;
  properties?: Record<string, Schema>;
  required?: string[];
  pattern?: string;
  minimum?: number;
  exclusiveMinimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  minItems?: number;
  maxItems?: number;
}

const DEBUGGER = ['debugger.attach', 'debugger.sendCommand'];

const apiCalls: Record<Method, readonly string[]> = {
  'windows.list': ['windows.getAll'],
  'windows.create': ['windows.create'],
  'windows.update': ['windows.update', 'windows.get'],
  'windows.remove': ['windows.remove'],
  'tabs.list': ['tabs.query'],
  'tabGroups.list': ['tabGroups.query', 'tabs.query'],
  'tabs.group': ['tabs.group', 'tabGroups.update', 'tabGroups.get', 'tabs.query'],
  'tabGroups.update': ['tabGroups.update', 'tabs.query'],
  'tabs.ungroup': ['tabs.ungroup'],
  'tabs.move': ['tabs.move'],
  'tabGroups.move': ['tabGroups.move', 'tabs.query'],
  'tabs.close': ['tabs.remove'],
  'tabs.update': ['tabs.update'],
  'tabs.discard': ['tabs.discard'],
  'tabs.duplicate': ['tabs.duplicate'],
  'plan.apply': ['tabs.query', 'tabs.group', 'tabs.ungroup', 'tabGroups.query', 'tabGroups.update'],
  'plan.undo': ['tabs.query', 'tabs.group', 'tabs.ungroup', 'tabs.move', 'tabGroups.update'],
  'tabs.create': ['tabs.create', 'tabs.get', 'tabs.onUpdated'],
  'tabs.navigate': ['tabs.update', 'tabs.goBack', 'tabs.goForward', 'tabs.reload', 'tabs.get', 'tabs.onUpdated'],
  'tabs.waitFor': ['tabs.get', 'tabs.onUpdated', 'tabs.onRemoved'],
  'history.search': ['history.search'],
  'history.getVisits': ['history.getVisits'],
  'sessions.getRecentlyClosed': ['sessions.getRecentlyClosed'],
  'sessions.getDevices': ['sessions.getDevices'],
  'sessions.restore': ['sessions.restore'],
  'readingList.query': ['readingList.query'],
  'readingList.addEntry': ['readingList.addEntry'],
  'readingList.updateEntry': ['readingList.updateEntry', 'readingList.query'],
  'readingList.removeEntry': ['readingList.removeEntry'],
  'bookmarks.search': ['bookmarks.search'],
  'bookmarks.getRecent': ['bookmarks.getRecent'],
  'bookmarks.getChildren': ['bookmarks.getChildren'],
  'bookmarks.getSubTree': ['bookmarks.getSubTree'],
  'bookmarks.create': ['bookmarks.create'],
  'bookmarks.update': ['bookmarks.update'],
  'bookmarks.move': ['bookmarks.move'],
  'bookmarks.remove': ['bookmarks.remove'],
  'bookmarks.removeTree': ['bookmarks.removeTree'],
  'downloads.search': ['downloads.search'],
  'downloads.download': ['downloads.download'],
  'downloads.show': ['downloads.show'],
  'downloads.erase': ['downloads.erase'],
  'topSites.get': ['topSites.get'],
  'search.query': ['search.query'],
  'notifications.create': ['notifications.create'],
  'notifications.clear': ['notifications.clear'],
  'page.snapshot': DEBUGGER,
  'page.click': DEBUGGER,
  'page.hover': DEBUGGER,
  'page.type': DEBUGGER,
  'page.pressKey': DEBUGGER,
  'page.scroll': DEBUGGER,
  'page.screenshot': DEBUGGER,
  'page.waitFor': DEBUGGER,
  'page.evaluate': DEBUGGER,
  'page.listTools': DEBUGGER,
  'page.callTool': DEBUGGER,
  'cdp.send': DEBUGGER,
  'cdp.detach': ['debugger.detach'],
};

const sharedApiCalls: Record<string, Partial<Record<Browser, readonly string[]>>> = {
  [IDENTIFY_INSTANCES_TOOL]: { chrome: ['tabs.query'], firefox: ['tabs.query'], safari: ['tabs.query'] },
  [ASK_USER_TOOL]: {
    chrome: ['windows.create', 'windows.remove', 'notifications.create', 'notifications.clear'],
    firefox: ['scripting.executeScript', 'notifications.create', 'notifications.clear'],
    safari: ['scripting.executeScript'],
  },
  [CHAT_SEND_TOOL]: {
    chrome: ['sidePanel.setPanelBehavior', 'sidePanel.open', 'notifications.create', 'notifications.clear'],
    firefox: ['sidebarAction.toggle', 'sidebarAction.open', 'notifications.create', 'notifications.clear'],
  },
  [WATCH_TOOL]: { chrome: ['tabs.get', ...DEBUGGER] },
};

const ownApis = ['storage', 'alarms', 'runtime', 'action'];

const CHROME_DOCS = 'https://developer.chrome.com/docs/extensions/reference/api';
const MDN_DOCS = 'https://developer.mozilla.org/en-US/docs/Mozilla/Add-ons/WebExtensions/API';
const APPLE_DOCS = 'https://developer.apple.com/documentation/safariservices/assessing-your-safari-web-extension-s-browser-compatibility';

const mdnLinks = {
  api: (namespace: string) => `${MDN_DOCS}/${namespace}`,
  member: (namespace: string, member: string) => `${MDN_DOCS}/${namespace}/${member}`,
};

const officialDocs: Record<Browser, { source: string; api: (namespace: string) => string; member: (namespace: string, member: string) => string }> = {
  chrome: {
    source: `Links go to the [Chrome extensions API reference](${CHROME_DOCS}). Edge, Brave and other Chromium browsers run the same extension.`,
    api: (namespace) => `${CHROME_DOCS}/${namespace}`,
    member: (namespace, member) => `${CHROME_DOCS}/${namespace}#${/^on[A-Z]/.test(member) ? 'event' : 'method'}-${member}`,
  },
  firefox: {
    source: `Links go to [Mozilla's WebExtensions API reference](${MDN_DOCS}). [docs/firefox.md](docs/firefox.md) lists where Firefox behaves differently from Chrome.`,
    ...mdnLinks,
  },
  safari: {
    source: `Apple has no reference page for each method. Its [guide to Safari's compatibility](${APPLE_DOCS}) lists what Safari leaves out and sends developers to Mozilla's compatibility data for the rest, so the links below go to Mozilla's reference. Each of those pages shows which Safari versions support the method.`,
    ...mdnLinks,
  },
};

const columns: readonly Browser[] = ['chrome', 'firefox', 'safari'];

const sections: { title: string; covers: string; methods: (method: Method) => boolean }[] = [
  { title: 'Windows', covers: 'List, open, change and close windows.', methods: (method) => method.startsWith('windows.') },
  {
    title: 'Tabs, groups and plans',
    covers: 'Find, open, change, move and close tabs, and organise them into groups.',
    methods: (method) => /^(tabs|tabGroups|plan)\./.test(method),
  },
  { title: 'History and closed tabs', covers: 'Find earlier pages and reopen closed tabs.', methods: (method) => /^(history|sessions)\./.test(method) },
  { title: 'Bookmarks', covers: 'Find and organise bookmarks.', methods: (method) => method.startsWith('bookmarks.') },
  { title: 'Reading List', covers: "Read and change Chrome's Reading List.", methods: (method) => method.startsWith('readingList.') },
  { title: 'Downloads', covers: 'Find, start and show downloads.', methods: (method) => method.startsWith('downloads.') },
  {
    title: 'Top sites, search and notifications',
    covers: 'See the most visited sites, search the web and notify the user.',
    methods: (method) => /^(topSites|search|notifications)\./.test(method),
  },
  { title: 'Page control', covers: 'Read and operate the page in a Chrome tab.', methods: (method) => method.startsWith('page.') },
  { title: 'DevTools', covers: 'Send raw DevTools commands to a Chrome tab.', methods: (method) => method.startsWith('cdp.') },
];

const capabilities: { can: string; methods?: readonly Method[]; shared?: Partial<Record<Browser, readonly string[]>> }[] = [
  {
    can: 'Find, open, switch, move, pin, mute, duplicate and close tabs',
    methods: ['tabs.list', 'tabs.create', 'tabs.update', 'tabs.move', 'tabs.duplicate', 'tabs.close'],
  },
  { can: 'Load pages, and wait until you have done something in a tab, such as signing in', methods: ['tabs.navigate', 'tabs.waitFor'] },
  { can: 'Open, focus, resize and close windows', methods: ['windows.list', 'windows.create', 'windows.update', 'windows.remove'] },
  { can: 'Read a page and take screenshots', methods: ['page.snapshot', 'page.screenshot', 'page.waitFor'] },
  { can: 'Click, type, press keys, scroll and hover in a page', methods: ['page.click', 'page.type', 'page.pressKey', 'page.scroll', 'page.hover'] },
  { can: 'Use the tools that a page offers to agents through WebMCP', methods: ['page.listTools', 'page.callTool'] },
  { can: 'Run JavaScript and DevTools commands in a page', methods: ['page.evaluate', 'cdp.send', 'cdp.detach'] },
  { can: 'Organise many tabs into groups in one step, with a preview and undo', methods: ['plan.apply', 'plan.undo'] },
  { can: 'Create, rename, colour, move and ungroup tab groups', methods: ['tabs.group', 'tabs.ungroup', 'tabGroups.list', 'tabGroups.update', 'tabGroups.move'] },
  { can: 'Unload tabs to free memory', methods: ['tabs.discard'] },
  { can: 'Search your history', methods: ['history.search', 'history.getVisits'] },
  { can: 'Reopen closed tabs and windows', methods: ['sessions.getRecentlyClosed', 'sessions.restore'] },
  { can: 'See the tabs open on your other signed-in devices', methods: ['sessions.getDevices'] },
  {
    can: 'Find and organise bookmarks',
    methods: [
      'bookmarks.search',
      'bookmarks.getRecent',
      'bookmarks.getChildren',
      'bookmarks.getSubTree',
      'bookmarks.create',
      'bookmarks.update',
      'bookmarks.move',
      'bookmarks.remove',
      'bookmarks.removeTree',
    ],
  },
  { can: 'Keep your Reading List', methods: ['readingList.query', 'readingList.addEntry', 'readingList.updateEntry', 'readingList.removeEntry'] },
  { can: 'Find, start and show downloads', methods: ['downloads.search', 'downloads.download', 'downloads.show', 'downloads.erase'] },
  { can: 'See your most visited sites and search with your default search engine', methods: ['topSites.get', 'search.query'] },
  { can: 'Show you a desktop notification', methods: ['notifications.create', 'notifications.clear'] },
  {
    can: '[Ask you to confirm something](docs/asking.md) in the page you are looking at',
    shared: { chrome: [ASK_USER_TOOL], firefox: [ASK_USER_TOOL], safari: [ASK_USER_TOOL] },
  },
  { can: '[Show you its tabs live](docs/live-view.md), and let you take over, in apps that support MCP Apps', shared: { chrome: [WATCH_TOOL] } },
  { can: '[Chat with you](docs/chat.md) in the side panel or sidebar', shared: { chrome: [CHAT_SEND_TOOL, CHAT_RECEIVE_TOOL], firefox: [CHAT_SEND_TOOL, CHAT_RECEIVE_TOOL] } },
  {
    can: 'Tell your [browsers and profiles](docs/profiles.md) apart by name',
    shared: Object.fromEntries(browsers.map((browser) => [browser, [STATUS_TOOL, IDENTIFY_INSTANCES_TOOL, NAME_INSTANCE_TOOL]])),
  },
];

const methods = browserApis.chrome;
const code = (text: unknown) => `\`${text}\``;
const codes = (items: readonly string[]) => items.map(code).join(', ');
const supporting = (method: Method) => columns.filter((browser) => browserSupports(browser, method));
const snakeName = (method: Method) => browserToolName('chrome', method).replace(/^chrome_/, '');

const CODE_IN_TEXT = /"([^"\s]*(?::\/\/|_{2,})[^"]*)"|\b(?:(?:chrome|firefox|safari|browser)(?:_[a-z]+)+|continue_in_browser)\b/g;
const escapeText = (text: string) => text.replace(/[\\`*_[\]<>|]/g, '\\$&');

function prose(text: string): string {
  let result = '';
  let end = 0;
  for (const match of text.matchAll(CODE_IN_TEXT)) {
    result += escapeText(text.slice(end, match.index)) + code(match[1] ?? match[0]);
    end = match.index + match[0].length;
  }
  return result + escapeText(text.slice(end));
}

const table = (head: readonly string[], rows: readonly (readonly string[])[]) =>
  [head, head.map(() => '---'), ...rows].map((cells) => `| ${cells.join(' | ')} |`).join('\n');

function range(low: number | undefined, high: number | undefined, unit = ''): string[] {
  const top = high === Number.MAX_SAFE_INTEGER ? undefined : high;
  const bottom = low === Number.MIN_SAFE_INTEGER ? undefined : low;
  const counted = (count: number) => (unit ? ` ${unit}${count === 1 ? '' : 's'}` : '');
  if (bottom !== undefined && top !== undefined) return [`${bottom} to ${top}${counted(top)}`];
  if (bottom !== undefined) return [`at least ${bottom}${counted(bottom)}`];
  if (top !== undefined) return [`at most ${top}${counted(top)}`];
  return [];
}

function typeText(schema: Schema): string {
  if (schema.anyOf) return schema.anyOf.map(typeText).join(', or ');
  if (schema.enum) return schema.enum.map((value) => code(JSON.stringify(value))).join(' or ');
  const limits = [
    ...range(schema.minimum, schema.maximum),
    ...(schema.exclusiveMinimum === undefined ? [] : [`more than ${schema.exclusiveMinimum}`]),
    ...range(schema.minLength, schema.maxLength, 'character'),
    ...range(schema.minItems, schema.maxItems, 'item'),
    ...(schema.pattern ? [`matching ${code(schema.pattern)}`] : []),
  ];
  const name = schema.type === 'array' ? `array of ${typeText(schema.items ?? {})}` : (schema.type ?? 'any value');
  return [name, ...limits].join(', ');
}

const described = (schema: Schema) => typeText(schema) + (schema.default === undefined ? '' : `, default ${code(JSON.stringify(schema.default))}`);

function parameterRows(schema: Schema, prefix = ''): string[][] {
  return Object.entries(schema.properties ?? {}).flatMap(([name, property]) => {
    const path = `${prefix}${name}`;
    const nested = property.type === 'array' ? property.items : property;
    return [
      [code(path), described(property), schema.required?.includes(name) ? 'Yes' : 'No', prose(property.description ?? '')],
      ...(nested?.properties ? parameterRows(nested, property.type === 'array' ? `${path}[].` : `${path}.`) : []),
    ];
  });
}

function parameters(schema: Schema): string {
  const rows = parameterRows(schema);
  if (!rows.length) return 'No parameters.';
  const shown = rows.some((row) => row[3]) ? 4 : 3;
  return table(['Parameter', 'Type', 'Required', 'Description'].slice(0, shown), rows.map((row) => row.slice(0, shown)));
}

const withoutInstance = (schema: Schema): Schema => {
  const { instance: _instance, ...properties } = schema.properties ?? {};
  return { ...schema, properties };
};

function effect({ annotations }: Tool): string {
  if (annotations?.readOnlyHint) return 'Read-only';
  return annotations?.destructiveHint ? 'Destructive' : 'Makes changes';
}

const results = { json: 'JSON', text: 'text', image: 'an image' };
const facts = (items: readonly string[]) => items.join(' · ');

function differences(browser: Browser, method: Method, chrome: Schema, own: Schema): string[] {
  const label = browserLabels[browser];
  const notes: string[] = [];
  const { description } = browserTool(browser, method);
  if (description.replaceAll(`${browser}_`, 'chrome_') !== browserTool('chrome', method).description) notes.push(`**${label}:** ${prose(description)}`);
  const missing = Object.keys(chrome.properties ?? {}).filter((name) => !own.properties?.[name]);
  if (missing.length) notes.push(`${label} does not take ${listOf(missing.map(code), 'or')}.`);
  for (const [name, property] of Object.entries(own.properties ?? {})) {
    const original = chrome.properties?.[name];
    if (original && described(original) !== described(property)) notes.push(`In ${label}, ${code(name)} is ${described(property)}.`);
  }
  return notes;
}

export function toolReference({ tools, prompts, live }: Surface) {
  const toolNamed = (name: string) => {
    const tool = tools.find((candidate) => candidate.name === name);
    if (!tool) throw new Error(`The server has no ${name}.`);
    return tool;
  };
  const schemaOf = (browser: Browser, method: Method) => withoutInstance(toolNamed(browserToolName(browser, method)).inputSchema as Schema);
  const shared = tools.filter(({ name }) => name.startsWith('browser_'));

  const apisOf = (browser: Browser) => {
    const calls = [
      ...methods.filter((method) => browserSupports(browser, method)).flatMap((method) => apiCalls[method]),
      ...Object.values(sharedApiCalls).flatMap((byBrowser) => byBrowser[browser] ?? []),
    ];
    const members = new Map<string, Set<string>>();
    for (const call of calls) {
      const [namespace, member] = call.split('.') as [string, string];
      members.set(namespace, (members.get(namespace) ?? new Set()).add(member));
    }
    const { api, member: memberLink, source } = officialDocs[browser];
    const linked = (name: string, url: string) => `[${code(name)}](${url})`;
    return [
      `### ${browserLabels[browser]} APIs`,
      source,
      table(
        ['API', 'Methods and events'],
        [...members].map(([namespace, names]) => [linked(namespace, api(namespace)), [...names].map((name) => linked(name, memberLink(namespace, name))).join(', ')]),
      ),
      `For itself, the extension also uses ${listOf(ownApis.map((name) => linked(name, api(name))))}, to keep its settings, stay connected and show its toolbar button.`,
    ].join('\n\n');
  };

  const capabilitiesOf = (browser: Browser) =>
    [
      `### In ${browserLabels[browser]}`,
      table(
        ['Your agent can', 'Tools'],
        capabilities.flatMap(({ can, methods: own = [], shared: across = {} }) => {
          const names = [...own.filter((method) => browserSupports(browser, method)).map(snakeName), ...(across[browser] ?? [])];
          return names.length ? [[can, names.map((name) => `[${code(name)}](#${name})`).join(', ')]] : [];
        }),
      ),
    ].join('\n\n');

  const browserEntry = (method: Method) => {
    const tool = toolNamed(browserToolName('chrome', method));
    const schema = schemaOf('chrome', method);
    const others = supporting(method).filter((browser) => browser !== 'chrome');
    return [
      `#### ${code(snakeName(method))}`,
      `${codes(supporting(method).map((browser) => browserToolName(browser, method)))}`,
      facts([effect(tool), `Returns ${results[toolOutput(method)]}`, `Calls ${codes(apiCalls[method])}`]),
      prose(browserTool('chrome', method).description),
      parameters(schema),
      ...others.flatMap((browser) => differences(browser, method, schema, schemaOf(browser, method))),
    ].join('\n\n');
  };

  const sharedCalls = (name: string) => {
    const calls = columns.flatMap((browser) => {
      const own = sharedApiCalls[name]?.[browser];
      return own ? [{ label: browserLabels[browser], calls: codes(own) }] : [];
    });
    const alike = calls.length === columns.length && calls.every((entry) => entry.calls === calls[0]!.calls);
    return alike ? [`Calls ${calls[0]!.calls}`] : calls.map((entry) => `In ${entry.label}, calls ${entry.calls}`);
  };

  const sharedEntry = (tool: Tool) =>
    [`#### ${code(tool.name)}`, facts([effect(tool), ...sharedCalls(tool.name)]), prose(tool.description ?? ''), parameters(tool.inputSchema as Schema)].join('\n\n');

  const folded = (title: string, covers: string, entries: string[]) =>
    [`### ${title}`, covers, `<details>\n<summary>${entries.length} tool definition${entries.length === 1 ? '' : 's'}</summary>`, ...entries, '</details>'].join('\n\n');

  const counts = columns.map((browser) => `${browserApis[browser].length} for ${browserLabels[browser]}`);
  const instance = (toolNamed('chrome_windows_list').inputSchema as Schema).properties!.instance!;

  return {
    capabilities: [
      'Each tool name links to its definition. A full name starts with the browser, so `tabs_list` is `chrome_tabs_list` in Chrome. Names that start with `browser_` are already complete.',
      ...columns.map(capabilitiesOf),
    ].join('\n\n'),
    extensionApis: [
      'These are the browser extension APIs that the tools call in each browser, with links to the official documentation. They show what access anybrowser uses. Agents never call them directly: they use the [MCP tools](#mcp-tools).',
      ...columns.map(apisOf),
      'The server reaches the extension through its own typed API, defined with Protocol Buffers. Only people working on anybrowser need it; see [docs/protocol.md](docs/protocol.md).',
    ].join('\n\n'),
    mcpTools: [
      `The server offers ${tools.length} tools: ${listOf([...counts, `${shared.length} that work across browsers`])}. A browser's tools start with its name, so \`tabs_list\` below is \`chrome_tabs_list\`, \`firefox_tabs_list\` and \`safari_tabs_list\`. [What it can do in your browser](#what-it-can-do-in-your-browser) lists them by purpose.`,
      `Every browser tool also takes the optional string \`instance\`. ${prose(instance.description!)}`,
      `Tools refuse parameters that are not in their definition. Each definition gives the description that agents read, with the Chrome names, and then what differs in the other browsers.`,
      folded('Across browsers', 'See what is connected, tell profiles apart, [ask the user in the page](docs/asking.md) and [chat with them](docs/chat.md).', shared.map(sharedEntry)),
      folded(
        'Live view',
        'Only apps that support [MCP Apps](docs/live-view.md) get this tool, so it is not in the count above.',
        live.tools.filter(({ name }) => name === WATCH_TOOL).map(sharedEntry),
      ),
      ...sections.map(({ title, covers, methods: belongs }) => folded(title, covers, methods.filter(belongs).map(browserEntry))),
      '### Prompts',
      table(
        ['Prompt', 'What it does', 'Optional argument'],
        prompts.map(({ name, description, argument }) => [code(name), prose(description ?? ''), argument ? `${code(argument.name)}: ${prose(argument.description ?? '')}` : '']),
      ),
    ].join('\n\n'),
  };
}

export function replaceSection(markdown: string, heading: string, body: string): string {
  const start = markdown.indexOf(`\n## ${heading}\n`);
  if (start === -1) throw new Error(`There is no "${heading}" section.`);
  const contentStart = start + `\n## ${heading}\n`.length;
  const next = markdown.indexOf('\n## ', contentStart);
  return `${markdown.slice(0, contentStart)}\n${body}\n${next === -1 ? '' : markdown.slice(next)}`;
}
