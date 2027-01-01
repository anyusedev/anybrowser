export const tab = {
  id: 1,
  windowId: 2,
  index: 0,
  title: 'Docs',
  url: 'https://example.com/',
  groupId: null,
  pinned: false,
  active: true,
  audible: false,
  muted: false,
  discarded: false,
  lastAccessed: 1789000000000.25,
};
export const window = { id: 2, focused: true, type: 'normal', state: 'maximized', incognito: false, tabCount: 1 };
const group = { id: 7, windowId: 2, title: 'Work', color: 'blue', collapsed: false, tabIds: [1, 3] };
const firefoxGroupId = 1798755929250017;
const session = { lastModified: 1789000000, tab: { ...tab, sessionId: '12' } };
const windowSession = { lastModified: 1789000000, window: { ...window, sessionId: '13', tabs: [{ ...tab, groupId: 7 }] } };
const node = { id: '5', parentId: '1', index: 0, title: 'Docs', url: 'https://example.com/', dateAdded: 1789000000000.5, syncing: false };
const entry = { url: 'https://example.com/', title: 'Docs', hasBeenRead: false, creationTime: 1789000000000.5, lastUpdateTime: 1789000000001 };
const download = {
  id: 4,
  url: 'https://example.com/a.zip',
  finalUrl: 'https://cdn.example.com/a.zip',
  referrer: '',
  filename: '/home/me/a.zip',
  mime: 'application/zip',
  danger: 'safe',
  startTime: '2026-12-31T10:00:00.000Z',
  state: 'in_progress',
  paused: false,
  canResume: true,
  exists: true,
  incognito: false,
  bytesReceived: 6_000_000_000,
  totalBytes: -1,
  fileSize: 6_000_000_000,
};

export type Samples = Record<string, { params: unknown; results: unknown[] }>;

export const samples: Samples = {
  'windows.list': { params: {}, results: [[], [window, { ...window, state: 'locked-fullscreen' }]] },
  'windows.create': { params: { url: ['https://a.example', 'https://b.example'], focused: false, state: 'normal', left: -10, width: 800 }, results: [{ ...window, tabs: [tab] }] },
  'windows.update': { params: { windowId: 2, focused: false, state: 'minimized', drawAttention: true, top: 0 }, results: [window] },
  'windows.remove': { params: { windowId: 0 }, results: [{ closed: 2 }] },
  'tabs.list': { params: { windowId: 0, url: ['*://*.example.com/*'], active: false, discarded: true }, results: [[], [tab, { ...tab, groupId: 7 }, { ...tab, groupId: firefoxGroupId }]] },
  'tabs.group': { params: { tabIds: [1, 3], groupId: 7, title: '', color: 'cyan', collapsed: false }, results: [group] },
  'tabs.ungroup': { params: { tabIds: [1] }, results: [{ ungrouped: [1] }] },
  'tabs.move': { params: { tabIds: [1], index: -1, windowId: 2 }, results: [[tab]] },
  'tabs.close': { params: { tabIds: [1, 2] }, results: [{ closed: [1, 2] }] },
  'tabs.update': { params: { tabId: 1, active: true, pinned: false, muted: false, autoDiscardable: true }, results: [tab] },
  'tabs.discard': { params: { tabIds: [1] }, results: [{ discarded: [tab], failed: [] }, { discarded: [], failed: [{ tabId: 1, error: 'No' }] }] },
  'tabs.duplicate': { params: { tabId: 1 }, results: [tab] },
  'tabs.create': { params: { url: 'example.com', windowId: 2, active: false }, results: [{ ...tab, loaded: false }] },
  'tabs.navigate': { params: { tabId: 1, to: 'back', timeoutMs: 0 }, results: [{ ...tab, loaded: true }] },
  'tabs.waitFor': { params: { tabId: 1, url: '*done*', title: 'Done', timeoutMs: 600_000 }, results: [{ ...tab, elapsedMs: 0 }] },
  'tabGroups.list': { params: { windowId: 2 }, results: [[], [group]] },
  'tabGroups.update': { params: { groupId: firefoxGroupId, color: 'orange' }, results: [{ ...group, id: firefoxGroupId, title: '', tabIds: [] }] },
  'tabGroups.move': { params: { groupId: 7, index: 0 }, results: [group, null] },
  'plan.apply': {
    params: { windowId: 2, groups: [{ title: 'Work', color: 'red', collapsed: true, tabIds: [1] }], ungroupTabIds: [3], dryRun: true },
    results: [
      {
        dryRun: true,
        actions: [
          { action: 'ungroup', tabIds: [3] },
          { action: 'addToGroup', groupId: 7, title: 'Work', tabIds: [1] },
          { action: 'createGroup', title: 'New', windowId: 2, tabIds: [4] },
        ],
        warnings: ['Tab 9 no longer exists; skipped.'],
      },
      { dryRun: true, actions: [], warnings: [] },
      { applied: true, groups: [{ title: 'Work', groupId: firefoxGroupId, tabCount: 1 }], warnings: [], undo: 'Call chrome_plan_undo' },
      { applied: true, groups: [], warnings: [], undo: 'Call chrome_plan_undo' },
    ],
  },
  'plan.undo': { params: {}, results: [{ restored: true, tabs: 3, groups: 0, warnings: [] }] },
  'history.search': {
    params: { text: '', startTime: 1.5, endTime: 1789000000000, maxResults: 10_000 },
    results: [[{ id: '1', url: 'https://example.com/', title: '', lastVisitTime: 1789000000000.123, visitCount: 2, typedCount: 0 }]],
  },
  'history.getVisits': {
    params: { url: 'https://example.com/' },
    results: [[{ id: '1', visitId: '2', visitTime: 1789000000000.5, referringVisitId: '0', transition: 'auto_toplevel', isLocal: true }]],
  },
  'sessions.getRecentlyClosed': { params: { maxResults: 25 }, results: [[session, windowSession]] },
  'sessions.getDevices': { params: { maxResults: 1 }, results: [[{ deviceName: 'Phone', sessions: [windowSession] }]] },
  'sessions.restore': { params: { sessionId: '12' }, results: [session, windowSession] },
  'readingList.query': { params: { hasBeenRead: false, url: 'https://example.com/', title: 'Docs' }, results: [[entry]] },
  'readingList.addEntry': { params: { url: 'https://example.com/', title: 'Docs', hasBeenRead: false }, results: [{ added: { url: 'https://example.com/', title: 'Docs', hasBeenRead: false } }] },
  'readingList.updateEntry': { params: { url: 'https://example.com/', title: 'New', hasBeenRead: true }, results: [entry, null] },
  'readingList.removeEntry': { params: { url: 'https://example.com/' }, results: [{ removed: 'https://example.com/' }] },
  'bookmarks.search': { params: { query: 'docs', url: 'https://example.com/', title: 'Docs' }, results: [[node]] },
  'bookmarks.getRecent': { params: { numberOfItems: 5 }, results: [[node]] },
  'bookmarks.getChildren': { params: { id: '0' }, results: [[node]] },
  'bookmarks.getSubTree': { params: { id: '1' }, results: [[{ id: '1', title: 'Bar', folderType: 'bookmarks-bar', children: [node] }]] },
  'bookmarks.create': { params: { parentId: '1', index: 0, title: '', url: 'https://example.com/' }, results: [node] },
  'bookmarks.update': { params: { id: '5', title: '', url: 'https://example.com/' }, results: [node] },
  'bookmarks.move': { params: { id: '5', parentId: '1', index: 0 }, results: [node] },
  'bookmarks.remove': { params: { id: '5' }, results: [{ removed: '5' }] },
  'bookmarks.removeTree': { params: { id: '5' }, results: [{ removed: '5' }] },
  'downloads.search': {
    params: {
      id: 0,
      query: ['a'],
      startedAfter: 'x',
      startedBefore: 'y',
      filenameRegex: '.',
      urlRegex: '.',
      mime: 'application/zip',
      state: 'in_progress',
      exists: false,
      orderBy: ['-startTime'],
      limit: 1,
    },
    results: [[download, { ...download, state: 'interrupted', error: 'USER_CANCELED', endTime: '2026-12-31T10:01:00.000Z' }]],
  },
  'downloads.download': { params: { url: 'https://example.com/a.zip', filename: 'a.zip', conflictAction: 'uniquify' }, results: [{ downloadId: 4 }] },
  'downloads.show': { params: { downloadId: 4 }, results: [{ shown: 4 }] },
  'downloads.erase': { params: { downloadId: 4 }, results: [{ erased: [4] }, { erased: [] }] },
  'topSites.get': { params: {}, results: [[{ url: 'https://example.com/', title: 'Docs' }]] },
  'search.query': { params: { text: 'cats', disposition: 'NEW_WINDOW', tabId: 0 }, results: [{ searched: 'cats', disposition: 'CURRENT_TAB' }, { searched: 'cats', tabId: 1 }] },
  'notifications.create': { params: { title: 'Done', message: '', contextMessage: 'x', requireInteraction: false, silent: true }, results: [{ notificationId: 'n1' }] },
  'notifications.clear': { params: { notificationId: 'n1' }, results: [{ cleared: false }] },
  'page.snapshot': { params: { tabId: 1, interestingOnly: false, maxNodes: 1 }, results: ['Page: Docs', ''] },
  'page.click': { params: { tabId: 1, ref: 'e4', x: 0, y: 10.5, button: 'middle', clickCount: 2 }, results: [{ clicked: { x: 0, y: 10.5 } }] },
  'page.hover': { params: { tabId: 1, ref: 'e4' }, results: [{ hovered: { x: 1, y: 2 } }] },
  'page.type': { params: { tabId: 1, text: '', ref: 'e4', clear: true, submit: false }, results: [{ typed: 0, submitted: false }] },
  'page.pressKey': { params: { tabId: 1, key: 'Control+A' }, results: [{ pressed: 'Control+A' }] },
  'page.scroll': { params: { tabId: 1, ref: 'e4', deltaX: 0, deltaY: -99.5 }, results: [{ scrolled: { deltaX: 0, deltaY: -99.5 } }] },
  'page.screenshot': { params: { tabId: 1, fullPage: false, format: 'jpeg', quality: 0 }, results: [{ data: 'iVBORw0KGg==', mimeType: 'image/png' }] },
  'page.waitFor': { params: { tabId: 1, text: 'Done', gone: false, timeoutMs: 0 }, results: [{ matched: true, elapsedMs: 12 }] },
  'page.evaluate': {
    params: { tabId: 1, expression: '1' },
    results: [{ value: null }, { value: 0 }, { value: '' }, { value: [1, 'a', null, { b: false }] }, { value: { deep: { list: [] } } }],
  },
  'page.listTools': {
    params: { tabId: 1 },
    results: [
      { tools: [], note: 'No tools' },
      { tools: [{ name: 'add', description: '', inputSchema: { type: 'object' }, outputSchema: true, annotations: { readOnlyHint: true }, frameId: 'F' }] },
    ],
  },
  'page.callTool': { params: { tabId: 1, name: 'add', input: { item: { id: 1, tags: ['a'] } }, frameId: 'F', timeoutMs: 1 }, results: [{ output: null }, { output: { ok: true } }] },
  'cdp.send': { params: { tabId: 1, method: 'Page.navigate', params: { url: 'x', nested: { a: [1] } } }, results: [{}, { frameId: 'F', count: 1.5 }] },
  'cdp.detach': { params: { tabId: 1 }, results: [{ detached: true }] },
  'chat.send': { params: { text: 'Hi', buttons: [{ label: 'Submit', primary: true }, { label: 'Not yet' }], after: 0, conversation: 'c1', agentSession: { id: 's1', name: 'Main' } }, results: [{ seq: 1, conversation: 'c1' }] },
  'chat.receive': {
    params: { waitMs: 0, after: 3, conversation: 'c1', agentSession: { id: 's1' } },
    results: [
      { messages: [], ended: false },
      { messages: [{ seq: 2, text: 'Hello', sentAt: 1789000000000, tab: { title: 'Docs', url: 'https://example.com/' }, clickedButtonIn: 'Submit?' }], ended: true, conversation: 'c1' },
    ],
  },
  'chat.peek': { params: { after: 0, conversation: 'c1', agentSession: { id: 's1' } }, results: [{ unread: 0, ended: false }, { unread: 2, ended: false, conversation: 'c1' }] },
  'ask.show': {
    params: { tabId: 1, title: 'Sure?', message: 'Really', confirmLabel: 'Yes', cancelLabel: 'No' },
    results: [{ askId: 'a1', tab: { id: 1, title: '', url: 'https://example.com/' } }],
  },
  'ask.wait': { params: { askId: 'a1', waitMs: 0 }, results: ['pending', 'confirmed', 'cancelled', 'navigated', 'tabClosed', 'expired'].map((answer) => ({ answer })) },
  'ask.cancel': { params: { askId: 'a1' }, results: [{ removed: false }] },
  'live.watch': {
    params: { viewer: 'v1', tabIds: [1], focusTabId: 1, after: 1789000000000, waitMs: 0, restartTabId: 1 },
    results: [
      { cursor: 1789000000001, controller: 'agent', tabs: [], frames: [] },
      {
        cursor: 1789000000002,
        controller: 'user',
        tabs: [{ id: 1, title: 'Docs', url: 'https://example.com/', picture: 'streaming', agent: 'codex', lastUsedAt: 1789000000000 }],
        frames: [{ tabId: 1, data: 'iVBORw0KGg==', width: 1280, height: 720.5 }],
      },
    ],
  },
  'live.control': { params: { controller: 'user' }, results: [{ controller: 'user' }, { controller: 'agent' }] },
  'live.input': {
    params: {
      tabId: 1,
      events: [
        { type: 'mouse_down', x: 0, y: 10.5, button: 'left', clickCount: 1, modifiers: 8 },
        { type: 'wheel', x: 1, y: 2, deltaX: 0, deltaY: -40 },
        { type: 'key', key: 'Control+A' },
        { type: 'text', text: 'Hi' },
      ],
    },
    results: [{ delivered: 4 }],
  },
  'instance.setName': { params: { name: '' }, results: [{ instanceId: 'abc', name: 'Work' }, { instanceId: 'abc', name: null }] },
};

const firefoxTab = { ...tab, lastAccessed: 1798761772136 };
const firefoxSession = { lastModified: 1798761772139, tab: { ...firefoxTab, sessionId: '0' } };
const firefoxNode = {
  id: 'lAFALSnrJL5e',
  title: 'Docs',
  index: 1,
  dateAdded: 1798761773819,
  type: 'bookmark',
  url: 'https://example.com/',
  parentId: 'unfiled_____',
};
const firefoxSeparator = { ...firefoxNode, title: '', type: 'separator', url: 'data:' };
const firefoxFolder = { id: 'unfiled_____', title: 'Other Bookmarks', index: 3, dateGroupModified: 1798761773819, type: 'folder', parentId: 'root________' };
export const firefoxDownload = {
  id: 1,
  url: 'https://example.com/a.html',
  filename: '/home/me/a.html',
  incognito: false,
  cookieStoreId: 'firefox-default',
  danger: 'safe',
  mime: 'text/html',
  startTime: '2027-01-01T00:02:52.166Z',
  state: 'complete',
  paused: false,
  canResume: false,
  bytesReceived: 209,
  totalBytes: -1,
  fileSize: 209,
  exists: true,
  byExtensionId: 'anybrowser@anyuse.dev',
  byExtensionName: 'anybrowser',
};

export const firefoxSamples: Samples = {
  ...Object.fromEntries(Object.entries(samples).filter(([method]) => method.startsWith('bookmarks.') || method.startsWith('downloads.'))),
  'history.search': {
    params: samples['history.search']!.params,
    results: [[{ id: 'OAsam5VT3dPU', url: 'https://example.com/', title: 'Docs', lastVisitTime: 1798761772166, visitCount: 1 }]],
  },
  'history.getVisits': {
    params: samples['history.getVisits']!.params,
    results: [[{ id: 'OAsam5VT3dPU', visitId: '2', visitTime: 1798761772166, referringVisitId: '0', transition: 'link' }]],
  },
  'sessions.getRecentlyClosed': { params: { maxResults: 25 }, results: [[firefoxSession]] },
  'sessions.restore': { params: { sessionId: '0' }, results: [firefoxSession] },
  'bookmarks.search': { params: { query: 'docs', url: 'https://example.com/', title: 'Docs' }, results: [[firefoxNode]] },
  'bookmarks.getRecent': { params: { numberOfItems: 5 }, results: [[firefoxNode]] },
  'bookmarks.getChildren': { params: { id: 'unfiled_____' }, results: [[firefoxSeparator, firefoxNode]] },
  'bookmarks.getSubTree': { params: { id: 'unfiled_____' }, results: [[{ ...firefoxFolder, children: [firefoxSeparator, firefoxNode] }]] },
  'bookmarks.create': { params: { parentId: 'unfiled_____', index: 0, title: '', url: 'https://example.com/' }, results: [firefoxNode] },
  'bookmarks.update': { params: { id: 'lAFALSnrJL5e', title: '', url: 'https://example.com/' }, results: [firefoxNode] },
  'bookmarks.move': { params: { id: 'lAFALSnrJL5e', parentId: 'menu________', index: 0 }, results: [firefoxNode] },
  'downloads.search': {
    params: samples['downloads.search']!.params,
    results: [[firefoxDownload, { ...firefoxDownload, state: 'interrupted', error: 'USER_CANCELED', endTime: '2027-01-01T00:03:00.000Z' }]],
  },
  'topSites.get': { params: {}, results: [[{ url: 'https://example.com/', title: 'Docs', type: 'url' }, { url: 'https://search.example/', type: 'search' }]] },
  'notifications.create': { params: { title: 'Done', message: '' }, results: [{ notificationId: 'n1' }] },
  'notifications.clear': { params: { notificationId: 'n1' }, results: [{ cleared: false }] },
};
