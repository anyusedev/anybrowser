import type { ToolAnnotations } from '@modelcontextprotocol/sdk/types.js';

export const titled = (title: string, hints: ToolAnnotations) => ({ title, annotations: { title, ...hints } });
