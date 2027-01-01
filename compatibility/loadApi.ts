import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { createFileRegistry, fromBinary, type FileRegistry } from '@bufbuild/protobuf';
import { FileDescriptorSetSchema } from '@bufbuild/protobuf/wkt';
import { ROOT } from './releases.ts';

const BUF = join(ROOT, 'node_modules/.bin/buf');

export const loadApi = (protoDir: string): FileRegistry =>
  createFileRegistry(
    fromBinary(FileDescriptorSetSchema, execFileSync(BUF, ['build', protoDir, '--as-file-descriptor-set', '-o', '-#format=binpb'], { stdio: ['ignore', 'pipe', 'inherit'] })),
  );
