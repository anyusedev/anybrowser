import { writeFileSync } from 'node:fs';
import { registryListing } from './listing.ts';

const [, , target = 'server.json'] = process.argv;
writeFileSync(target, `${JSON.stringify(registryListing(), null, 2)}\n`);
