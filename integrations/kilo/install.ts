import { openCodeFamilyAgent } from '../install/openCodeFamily.ts';

export const kilo = openCodeFamilyAgent({
  id: 'kilo',
  label: 'Kilo Code',
  fileNames: ['kilo.jsonc', 'kilo.json', 'opencode.jsonc', 'opencode.json', 'config.json'],
});
