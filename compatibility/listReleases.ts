import { supportedExtensions, supportedServers } from './releases.ts';

console.log(`extension=${JSON.stringify(supportedExtensions().map(({ version }) => version))}`);
console.log(`server=${JSON.stringify(supportedServers())}`);
