import type { DescEnum, DescField, DescMessage, DescMethod } from '@bufbuild/protobuf';
import { apiServicesNewestFirst, methodOf, methodsOf, rpcNameOf } from './api.ts';
import { ASK_USER_TOOL, isAskMethod } from './ask.ts';
import { browserSupports, browserTool, browserToolName, isBrowser, type Browser } from './browsers.ts';
import { CHAT_SEND_METHOD, chatSendToolArguments, chatToolNames, isChatMethod } from './chat.ts';
import { isInRelease, laterRelease } from './lifecycle.ts';
import { isLiveMethod, WATCH_TOOL } from './live.ts';
import { enumValueOf } from './mapping.ts';
import type { HelloMessage } from './messages.ts';
import { NAME_INSTANCE_TOOL, SET_INSTANCE_NAME_METHOD, toolDefinitions, type Method } from './tools.ts';

export const FIRST_TYPED_RELEASE = '0.8.0';

type Extension = Pick<HelloMessage, 'browser' | 'extensionVersion' | 'services'>;

function rpcsOf({ extensionVersion, services }: Extension): Map<string, DescMethod> {
  const typedVersion = laterRelease(extensionVersion, FIRST_TYPED_RELEASE);
  const rpcs = apiServicesNewestFirst
    .filter((service) => (services?.includes(service.typeName) ?? true) && isInRelease(service, typedVersion))
    .flatMap((service) => service.methods)
    .filter((rpc) => isInRelease(rpc, extensionVersion));
  return new Map([...rpcs].reverse().map((rpc) => [methodOf(rpcNameOf(rpc)), rpc]));
}

function enumProblems(type: DescEnum, text: unknown, path: string, version: string): string[] {
  const value = enumValueOf(type, text);
  return value && !isInRelease(value, version) ? [`${path} ${JSON.stringify(text)}`] : [];
}

function fieldProblems(field: DescField, value: unknown, path: string, version: string): string[] {
  if (!isInRelease(field, version)) return [path];
  return [value].flat().flatMap((item) => {
    if (field.enum) return enumProblems(field.enum, item, path, version);
    return field.message ? messageProblems(field.message, item, `${path}.`, version) : [];
  });
}

function messageProblems(type: DescMessage, json: unknown, prefix: string, version: string): string[] {
  if (json === null || typeof json !== 'object') return [];
  const given = json as Record<string, unknown>;
  return type.fields.filter(({ jsonName }) => given[jsonName] != null).flatMap((field) => fieldProblems(field, given[field.jsonName], `${prefix}${field.jsonName}`, version));
}

export function unsupportedArguments(extension: Extension, method: string, params: unknown): string[] {
  const rpc = rpcsOf(extension).get(method);
  return rpc ? [...new Set(messageProblems(rpc.input, params, '', extension.extensionVersion))] : [];
}

export function toolNameOf(browser: string, method: string): string {
  if (method === SET_INSTANCE_NAME_METHOD) return NAME_INSTANCE_TOOL;
  if (isChatMethod(method)) return chatToolNames[method];
  if (isAskMethod(method)) return ASK_USER_TOOL;
  if (isLiveMethod(method)) return WATCH_TOOL;
  return isBrowser(browser) && method in toolDefinitions ? browserToolName(browser, method as Method) : method;
}

function argumentsOf(browser: Browser, method: string): readonly string[] {
  if (method === CHAT_SEND_METHOD) return chatSendToolArguments;
  return browserSupports(browser, method) ? Object.keys(browserTool(browser, method).params) : [];
}

export interface Gaps {
  missingTools: string[];
  missingArguments: string[];
}

export function gapsOf(extension: Extension): Gaps {
  const { browser, extensionVersion } = extension;
  if (!isBrowser(browser)) return { missingTools: [], missingArguments: [] };
  const rpcs = rpcsOf(extension);
  const methods = [...methodsOf(browser)].filter((method) => !isLiveMethod(method));
  const missingTools = new Set(methods.filter((method) => !rpcs.has(method)).map((method) => toolNameOf(browser, method)));
  const missingArguments = methods.flatMap((method) => {
    const rpc = rpcs.get(method);
    if (!rpc) return [];
    const names = argumentsOf(browser, method);
    return rpc.input.fields.filter((field) => names.includes(field.jsonName) && !isInRelease(field, extensionVersion)).map(({ jsonName }) => `${toolNameOf(browser, method)}.${jsonName}`);
  });
  return { missingTools: [...missingTools], missingArguments };
}
