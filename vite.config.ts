/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [svelte()],
  clearScreen: false,
  server: { port: 1431, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  // Only the app's tests: tools/tft has its own node:test files (`node --test` there).
  test: { include: ['src/**/*.{test,spec}.ts'] },
  build: { target: 'es2022', outDir: 'dist', emptyOutDir: true },
});
