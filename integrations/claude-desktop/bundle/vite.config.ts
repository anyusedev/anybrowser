import { resolve } from 'node:path';
import { defineConfig } from 'vite';

const fromHere = (path: string) => resolve(import.meta.dirname, path);

export default defineConfig({
  define: {
    'process.env.WS_NO_BUFFER_UTIL': JSON.stringify('1'),
    'process.env.WS_NO_UTF_8_VALIDATE': JSON.stringify('1'),
  },
  build: {
    ssr: fromHere('../../../packages/server/src/standalone.ts'),
    target: 'node20',
    outDir: fromHere('../dist/server'),
    emptyOutDir: true,
    rollupOptions: {
      output: { entryFileNames: 'index.js' },
    },
  },
  ssr: { noExternal: true },
});
