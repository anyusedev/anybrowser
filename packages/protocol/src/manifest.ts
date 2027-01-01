import { z } from 'zod';
import { apiServicesNewestFirst, bareResults, inlinedResults, methodAliases } from './api.ts';
import { chatToolNames } from './chat.ts';
import { browserApis, browserLabels, browsers, browserTool, browserToolName, extensionOrigin, instanceParam, toolAnnotations, toolOutput, toolTitle } from './browsers.ts';
import { JSON_SUBPROTOCOL, PROTOBUF_SUBPROTOCOL } from './codec.ts';
import { CHROME_WEB_STORE_URL, DEFAULT_PORT, EXTENSION_LABEL, PROTOCOL_VERSION, REPLACED_CLOSE_CODE, SERVER_NAME, SERVER_PACKAGE } from './constants.ts';
import { strictInput } from './strictInput.ts';
import { enumText, omittedWhenEmpty, omittedWhenEmptyWithout, nullWhenUnset } from './mapping.ts';
import { IDENTIFY_INSTANCES_TOOL, NAME_INSTANCE_TOOL, SET_INSTANCE_NAME_METHOD } from './tools.ts';

const inputSchema = (params: Record<string, z.ZodType>) => z.toJSONSchema(strictInput(params), { target: 'draft-7', io: 'input' });

export const manifest = () => ({
  serverName: SERVER_NAME,
  serverPackage: SERVER_PACKAGE,
  extensionLabel: EXTENSION_LABEL,
  chromeWebStoreUrl: CHROME_WEB_STORE_URL,
  defaultPort: DEFAULT_PORT,
  protocolVersion: PROTOCOL_VERSION,
  replacedCloseCode: REPLACED_CLOSE_CODE,
  jsonSubprotocol: JSON_SUBPROTOCOL,
  protobufSubprotocol: PROTOBUF_SUBPROTOCOL,
  browsers: browsers.map((browser) => ({ id: browser, label: browserLabels[browser], origin: extensionOrigin(browser) })),
  services: apiServicesNewestFirst.map(({ typeName }) => typeName),
  identifyInstancesTool: IDENTIFY_INSTANCES_TOOL,
  nameInstanceTool: NAME_INSTANCE_TOOL,
  sharedTools: { [SET_INSTANCE_NAME_METHOD]: NAME_INSTANCE_TOOL, ...chatToolNames },
  methodAliases,
  bareResults,
  inlinedResults,
  enumText,
  omittedWhenEmpty: [...omittedWhenEmpty],
  omittedWhenEmptyWithout,
  nullWhenUnset: [...nullWhenUnset],
  tools: browsers.flatMap((browser) =>
    browserApis[browser].map((method) => {
      const { description, params } = browserTool(browser, method);
      return {
        name: browserToolName(browser, method),
        title: toolTitle(browser, method),
        browser,
        method,
        description: `${browserLabels[browser]}: ${description}`,
        output: toolOutput(method),
        inputSchema: inputSchema({ ...params, instance: instanceParam }),
        annotations: toolAnnotations(browser, method),
      };
    }),
  ),
});
