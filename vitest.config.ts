import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, 'src'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.ts'],
    // MCU 的 ESM 产物用无后缀相对导入（dynamiccolor/dynamic_color），
    // Node 解析不了；交给 Vite 转译一次就能正常加载。
    server: { deps: { inline: ['@material/material-color-utilities'] } },
  },
});
