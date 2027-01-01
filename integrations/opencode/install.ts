import { openCodeFamilyAgent } from '../install/openCodeFamily.ts';

export const opencode = openCodeFamilyAgent({
  id: 'opencode',
  label: 'OpenCode',
  fileNames: ['opencode.jsonc', 'opencode.json', 'config.json'],
});
