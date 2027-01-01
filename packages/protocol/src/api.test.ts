import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import extensionPackage from '../../extension/package.json' with { type: 'json' };
import { apiRpcs, apiServicesNewestFirst, decodeParams, decodeResult, encodeParams, encodeResult, findRpc, methodOf, rpcForMethod, rpcNameOf, servicesFor } from './api.ts';
import { ASK_CANCEL_METHOD, ASK_SHOW_METHOD, ASK_WAIT_METHOD, askCancelParams, askShowParams, askWaitParams } from './ask.ts';
import { browserApis, browserTool, browsers, type Browser } from './browsers.ts';
import { CHAT_PEEK_METHOD, CHAT_RECEIVE_METHOD, CHAT_SEND_METHOD, chatPeekParams, chatReceiveParams, chatSendParams } from './chat.ts';
import { LIVE_CONTROL_METHOD, LIVE_INPUT_METHOD, LIVE_WATCH_METHOD, liveControlParams, liveInputParams, liveWatchParams } from './live.ts';
import { lifecycleProblems, markedLifecycle } from './lifecycle.ts';
import { firefoxDownload, firefoxSamples, samples, tab, window } from './samples.ts';
import { SET_INSTANCE_NAME_METHOD, setInstanceNameParams, toolDefinitions, type Method } from './tools.ts';

const schemas: Record<string, z.ZodObject> = {
  ...Object.fromEntries(Object.entries(toolDefinitions).map(([method, { params }]) => [method, params])),
  [CHAT_SEND_METHOD]: chatSendParams,
  [CHAT_RECEIVE_METHOD]: chatReceiveParams,
  [CHAT_PEEK_METHOD]: chatPeekParams,
  [ASK_SHOW_METHOD]: askShowParams,
  [ASK_WAIT_METHOD]: askWaitParams,
  [ASK_CANCEL_METHOD]: askCancelParams,
  [LIVE_WATCH_METHOD]: liveWatchParams,
  [LIVE_CONTROL_METHOD]: liveControlParams,
  [LIVE_INPUT_METHOD]: liveInputParams,
  [SET_INSTANCE_NAME_METHOD]: setInstanceNameParams,
} as unknown as Record<string, z.ZodObject>;

const allServices = new Set(apiServicesNewestFirst.map(({ typeName }) => typeName));
const servicesOf = (browser: Browser): ReadonlySet<string> => new Set(servicesFor(browser));
const firefoxRpcOf = (method: string) => rpcForMethod(method, servicesOf('firefox'))!;
const rpcOf = (method: string) => rpcForMethod(method, servicesOf('chrome'))!;
const jsonOf = (value: unknown) => JSON.parse(JSON.stringify(value));
const packageOf = (service: string) => service.split('.')[1]!;
const firefoxOwnMethods = apiRpcs.filter((rpc) => packageOf(rpc.parent.typeName) === 'firefox').map((rpc) => methodOf(rpcNameOf(rpc)));

describe('the typed extension API', () => {
  it('has one rpc in Chrome for every bridge method and no others', () => {
    const methods = apiRpcs.filter((rpc) => servicesOf('chrome').has(rpc.parent.typeName)).map((rpc) => methodOf(rpcNameOf(rpc)));
    expect(methods.sort()).toEqual(Object.keys(schemas).sort());
    expect(Object.keys(samples).sort()).toEqual(Object.keys(schemas).sort());
  });

  it.each(Object.keys(schemas))('%s has the same parameters as its tool', (method) => {
    expect(rpcOf(method).input.fields.map((field) => field.jsonName).sort()).toEqual(Object.keys(schemas[method]!.shape).sort());
  });

  it.each(Object.entries(samples))('%s carries every parameter and result unchanged', (method, { params, results }) => {
    const rpc = rpcOf(method);
    expect(Object.keys(params as object).sort()).toEqual(rpc.input.fields.map((field) => field.jsonName).filter((name) => name in (params as object)).sort());
    expect(jsonOf(decodeParams(rpc, encodeParams(rpc, params)))).toEqual(params);
    expect(schemas[method]!.safeParse(params).error).toBeUndefined();
    for (const result of results) expect(jsonOf(decodeResult(rpc, encodeResult(rpc, result)))).toEqual(result);
  });

  it('has a Firefox rpc only for what Firefox offers', () => {
    expect(firefoxOwnMethods.filter((method) => !(browserApis.firefox as readonly string[]).includes(method))).toEqual([]);
    expect(Object.keys(firefoxSamples).sort()).toEqual([...firefoxOwnMethods].sort());
  });

  it.each(Object.entries(firefoxSamples))('%s in Firefox has its tool’s parameters and carries every value unchanged', (method, { params, results }) => {
    const rpc = firefoxRpcOf(method);
    expect(packageOf(rpc.parent.typeName)).toBe('firefox');
    expect(rpc.input.fields.map((field) => field.jsonName).sort()).toEqual(Object.keys(browserTool('firefox', method as Method).params).sort());
    expect(jsonOf(decodeParams(rpc, encodeParams(rpc, params)))).toEqual(params);
    for (const result of results) expect(jsonOf(decodeResult(rpc, encodeResult(rpc, result)))).toEqual(result);
  });

  it('leaves out what Firefox reports as null', () => {
    const rpc = firefoxRpcOf('downloads.search');
    expect(decodeResult(rpc, encodeResult(rpc, [{ ...firefoxDownload, endTime: null, error: null }]))).toEqual([firefoxDownload]);
  });

  it('accepts only the conflict actions Firefox has', () => {
    const rpc = firefoxRpcOf('downloads.download');
    const carried = (conflictAction: string) => decodeParams(rpc, encodeParams(rpc, { url: 'https://example.com/', conflictAction }));
    expect(carried('overwrite')).toMatchObject({ conflictAction: 'overwrite' });
    expect(carried('prompt')).not.toHaveProperty('conflictAction');
  });

  it.each(Object.entries(toolDefinitions))('%s accepts every value of its choices', (method, { params }) => {
    const rpc = rpcOf(method);
    for (const field of rpc.input.fields.filter(({ fieldKind }) => fieldKind === 'enum')) {
      const choice = JSON.stringify((params as unknown as z.ZodObject).toJSONSchema().properties![field.jsonName]);
      const values = (JSON.parse(choice) as { enum: string[] }).enum;
      expect(values.length).toBeGreaterThan(0);
      for (const value of values) expect(decodeParams(rpc, encodeParams(rpc, { [field.jsonName]: value }))).toMatchObject({ [field.jsonName]: value });
    }
  });

  it('leaves out parameters that were not given, so the browser applies its defaults', () => {
    const rpc = rpcOf('page.click');
    expect(decodeParams(rpc, encodeParams(rpc, { tabId: 1 }))).toEqual({ tabId: 1 });
    expect(decodeParams(rpcOf('tabs.list'), encodeParams(rpcOf('tabs.list'), undefined))).toEqual({});
  });

  it('accepts one url where several are allowed', () => {
    const rpc = rpcOf('tabs.list');
    expect(decodeParams(rpc, encodeParams(rpc, { url: '*://a.example/*' }))).toEqual({ url: ['*://a.example/*'] });
  });

  it('leaves out what a browser does not report', () => {
    const rpc = rpcOf('tabs.list');
    const { groupId: _groupId, discarded: _discarded, lastAccessed: _lastAccessed, ...safariTab } = tab;
    expect(decodeResult(rpc, encodeResult(rpc, [{ ...safariTab, groupId: undefined }]))).toEqual([safariTab]);
  });

  it('drops result fields and choices the schema does not know', () => {
    const rpc = rpcOf('windows.list');
    const { state: _state, ...withoutState } = window;
    expect(decodeResult(rpc, encodeResult(rpc, [{ ...window, state: 'floating', vendor: 'x' }]))).toEqual([withoutState]);
  });

  it('refuses parameters of the wrong type', () => {
    expect(() => encodeParams(rpcOf('tabs.duplicate'), { tabId: 'one' })).toThrow();
  });

  it('finds an rpc by its full name', () => {
    expect(findRpc('anybrowser.browser.v1.TabsService/List')).toBe(rpcOf('tabs.list'));
    expect(findRpc('anybrowser.browser.v9.TabsService/List')).toBeUndefined();
    expect(methodOf('anybrowser.browser.v9.TabsService/List')).toBe('tabs.list');
    expect(methodOf('')).toBe('.');
  });
});

describe('servicesFor', () => {
  it.each(browsers)('offers in %s only shared services and its own', (browser) => {
    const packages = servicesFor(browser).map(packageOf);
    expect(packages.filter((name) => name !== 'browser' && name !== browser)).toEqual([]);
  });

  it('leaves no service unused', () => {
    expect(new Set(browsers.flatMap(servicesFor))).toEqual(allServices);
  });

  it('offers only what Safari implements', () => {
    expect(servicesFor('safari')).toEqual(['Windows', 'Tabs', 'Ask', 'Instance'].map((name) => `anybrowser.browser.v1.${name}Service`));
  });

  it('leaves page control, chat, the live view, the Reading List and the debugger out of Firefox', () => {
    const nameOf = (service: string) => service.split('.').at(-1);
    const inFirefox = new Set(servicesFor('firefox').map(nameOf));
    expect(servicesFor('chrome').map(nameOf).filter((name) => !inFirefox.has(name)).sort()).toEqual(['ChatService', 'DebuggerService', 'LiveService', 'PageService', 'ReadingListService']);
  });

  it.each(browsers)('covers every %s tool', (browser) => {
    const services = new Set(servicesFor(browser));
    expect(browserApis[browser].filter((method) => !rpcForMethod(method, services))).toEqual([]);
  });
});

describe('API lifecycle', () => {
  it('adds parameters only without a default, because a default would be sent to extensions that do not have them', () => {
    for (const browser of browsers) {
      for (const method of browserApis[browser]) {
        const { params } = browserTool(browser, method);
        const added = rpcForMethod(method, new Set(servicesFor(browser)))!.input.fields.filter((field) => markedLifecycle(field)?.since);
        for (const { jsonName } of added) expect(params[jsonName]?.safeParse(undefined) ?? { success: true }, `${method}.${jsonName}`).toEqual({ success: true });
      }
    }
  });

  it('marks every part of the API correctly for the next release', () => {
    expect(lifecycleProblems(apiServicesNewestFirst, extensionPackage.version)).toEqual([]);
  });
});
