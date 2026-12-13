import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// Large transforms pass through a file that both Node and esbuild must be able
// to delete. On Windows a checkout can have a different integrity level from %TEMP%.
if (process.platform === 'win32') {
  const temp = join(import.meta.dirname, '.build-cache', 'vite-temp');
  mkdirSync(temp, { recursive: true });
  process.env.TEMP = process.env.TMP = temp;
}

export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [vue()],
  build: { outDir: '../../out/renderer', emptyOutDir: true },
});
