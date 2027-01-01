import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { listOf } from '../../packages/protocol/src/browsers.ts';
import { STATUS_TOOL } from '../../packages/protocol/src/tools.ts';
import { buildChangedRelease, CHANGED_VERSION, type Change, type ChangedRelease } from '../support/changedRelease.ts';
import {
  EXTENSION_VERSION,
  extensionIsBefore,
  RELEASED_EXTENSION_VERSION,
  RELEASED_SERVER_VERSION,
  serverIsBefore,
  startHarness,
  useChangedExtension,
  type BridgeStatus,
  type Harness,
  type Tab,
} from '../support/harness.ts';

const TABS_PROTO = 'proto/anybrowser/browser/v1/tabs.proto';
const GROUPS_PROTO = 'proto/anybrowser/browser/v1/tab_groups.proto';
const TOOLS = 'packages/protocol/src/tools.ts';
const SAMPLES = 'packages/protocol/src/samples.ts';

const addedTool: Change[] = [
  {
    file: TABS_PROTO,
    find: '  rpc Discard(',
    replace: `  rpc Fold(TabsServiceCloseRequest) returns (TabsServiceCloseResponse) {\n    option (lifecycle.v1.method).since = "${CHANGED_VERSION}";\n  }\n  rpc Discard(`,
  },
  { file: TOOLS, find: "  'tabs.discard': {", replace: "  'tabs.fold': { title: 'Fold tabs', description: 'Fold tabs.', params: z.object({ tabIds: z.array(tabId) }), readOnly: false },\n  'tabs.discard': {" },
  { file: SAMPLES, find: "  'tabs.close': {", replace: "  'tabs.fold': { params: { tabIds: [1] }, results: [{ closed: [1] }] },\n  'tabs.close': {" },
];

const addedArgument: Change[] = [
  { file: TABS_PROTO, find: '  optional int64 group_id = 2;\n  optional string title = 3;', replace: `  optional double opened_after = 50 [(lifecycle.v1.field).since = "${CHANGED_VERSION}"];\n  optional int64 group_id = 2;\n  optional string title = 3;` },
  { file: TOOLS, find: '      lastFocusedWindow:', replace: '      openedAfter: z.number().optional(),\n      lastFocusedWindow:' },
];

const addedValue: Change[] = [
  { file: GROUPS_PROTO, find: '  GROUP_COLOR_ORANGE = 9;', replace: `  GROUP_COLOR_ORANGE = 9;\n  GROUP_COLOR_TEAL = 50 [(lifecycle.v1.enum_value).since = "${CHANGED_VERSION}"];` },
  { file: TOOLS, find: "'orange']", replace: "'orange', 'teal']" },
];

const addedResultField: Change[] = [
  { file: TABS_PROTO, find: '  bool pinned = 7;', replace: `  bool sleeping = 50 [(lifecycle.v1.field).since = "${CHANGED_VERSION}"];\n  bool pinned = 7;` },
];

const removedTool: Change[] = [
  { file: TABS_PROTO, find: '  rpc Duplicate(TabsServiceDuplicateRequest) returns (TabsServiceDuplicateResponse);\n', replace: '' },
  { file: TOOLS, find: /  'tabs\.duplicate': \{\n.*?\n  \},\n/s, replace: '' },
  { file: 'packages/protocol/src/browsers.ts', find: "    'tabs.duplicate',\n", replace: '' },
  { file: 'packages/protocol/src/browsers.ts', find: "    'tabs.duplicate',\n", replace: '' },
  { file: SAMPLES, find: "  'tabs.duplicate': { params: { tabId: 1 }, results: [tab] },\n", replace: '' },
];

const removedArgument: Change[] = [
  { file: TABS_PROTO, find: '  optional bool muted = 8;\n', replace: '' },
  { file: TOOLS, find: '      muted: z.boolean().optional(),\n      discarded', replace: '      discarded' },
];

const tabsList = 'chrome_tabs_list';
const missingArguments = [`${tabsList}.openedAfter`, ...(extensionIsBefore('0.9.0') ? ['browser_chat_send.buttons'] : [])];
const withoutIt = `Nothing was sent to the browser. Call ${tabsList} again without it.`;

describe.skipIf(RELEASED_SERVER_VERSION)('a server with a changed API and an older extension', () => {
  let release: ChangedRelease;
  let harness: Harness;

  beforeAll(async () => {
    release = buildChangedRelease('server', [...addedTool, ...addedArgument, ...addedValue, ...addedResultField]);
    harness = await startHarness({ server: { entry: release.serverEntry, env: { AGENT_BROWSER_BRIDGE_WORKER: '1' } } });
  });

  afterAll(async () => {
    await harness?.close();
    release?.remove();
  });

  it('lists what the extension lacks in the status and once after a result', async () => {
    const { browsers } = await harness.agent.call<BridgeStatus>(STATUS_TOOL);
    expect(browsers[0]).toMatchObject({
      extensionVersion: EXTENSION_VERSION,
      missingTools: ['chrome_tabs_fold'],
      missingArguments,
      notice: expect.stringContaining(`The Chrome extension is version ${EXTENSION_VERSION}, older than this server (${CHANGED_VERSION}).`),
    });
    expect((await harness.agent.raw(tabsList)).text).toContain(`does not have ${listOf(['chrome_tabs_fold', ...missingArguments])}. Everything else works.`);
    expect((await harness.agent.raw(tabsList)).text).not.toContain('does not have');
  });

  it('explains that a new tool needs a newer extension', async () => {
    const [tab] = await harness.agent.call<Tab[]>(tabsList);
    const result = await harness.agent.raw('chrome_tabs_fold', { tabIds: [tab!.id] });
    expect(result.isError).toBe(true);
    expect(result.text).toBe(
      `The Chrome extension is version ${EXTENSION_VERSION}, older than this server (${CHANGED_VERSION}), and does not have chrome_tabs_fold. Ask the user to quit and reopen Chrome, which installs the waiting extension update.`,
    );
  });

  it('refuses a new argument instead of dropping it, and works without it', async () => {
    const result = await harness.agent.raw(tabsList, { openedAfter: 1 });
    expect(result.isError).toBe(true);
    expect(result.text).toContain(`does not support openedAfter in ${tabsList}. ${withoutIt}`);
    expect((await harness.agent.raw(tabsList, { active: true })).isError).toBe(false);
  });

  it('refuses a new value instead of dropping it, and accepts the others', async () => {
    const tab = await harness.openFixture('second.html');
    const result = await harness.agent.raw('chrome_tabs_group', { tabIds: [tab.id], color: 'teal' });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('does not support color "teal" in chrome_tabs_group.');
    expect(await harness.agent.call('chrome_tabs_group', { tabIds: [tab.id], color: 'cyan' })).toMatchObject({ color: 'cyan' });
  });

  it('leaves out a new result field instead of inventing a value', async () => {
    const [tab] = await harness.agent.call<Tab[]>(tabsList);
    expect(tab).toHaveProperty('pinned', false);
    expect(tab).not.toHaveProperty('sleeping');
  });
});

describe.skipIf(RELEASED_EXTENSION_VERSION)('an extension with a changed API and an older server', () => {
  let release: ChangedRelease;
  let harness: Harness;
  let restoreExtension: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    release = buildChangedRelease('extension', [...removedTool, ...removedArgument, ...addedTool, ...addedArgument, ...addedResultField]);
    restoreExtension = await useChangedExtension(release.extensionRoot);
    harness = await startHarness();
  });

  afterAll(async () => {
    await harness?.close();
    await restoreExtension?.();
    release?.remove();
  });

  it('connects and keeps what did not change working', async () => {
    const { browsers } = await harness.agent.waitUntilConnected();
    expect(browsers[0]).toMatchObject({ extensionVersion: CHANGED_VERSION });
    const opened = await harness.openFixture('second.html');
    const tabs = await harness.agent.call<Tab[]>(tabsList, { pinned: false });
    expect(tabs.map(({ id }) => id)).toContain(opened.id);
    expect(tabs[0]).not.toHaveProperty('sleeping');
  });

  it('explains that the extension no longer has a tool', async () => {
    const [tab] = await harness.agent.call<Tab[]>(tabsList);
    const result = await harness.agent.raw('chrome_tabs_duplicate', { tabId: tab!.id });
    expect(result.isError).toBe(true);
    expect(result.text).toContain('chrome_tabs_duplicate');
    if (!serverIsBefore('0.9.0')) {
      expect(result.text).toMatch(/newer than this server \(.*\), and no longer has chrome_tabs_duplicate\. Ask the user to restart this agent session/);
    }
  });

  it('refuses an argument it no longer has instead of ignoring it', async () => {
    const result = await harness.agent.raw(tabsList, { muted: false });
    expect(result.isError).toBe(true);
    expect(result.text).toMatch(/does not know every argument or value passed to tabs\.list, so nothing was done/);
  });
});
