import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, 'src'),
      /* 'siyuan' 只有类型没有运行时，宿主在真实环境里注入。 */
      siyuan: resolve(import.meta.dirname, 'tests/mocks/siyuan.ts'),
    },
  },
  test: {
    environment: 'jsdom',
    css: { include: /\.scss/ },
    include: ['tests/**/*.test.ts'],
    // MCU 的 ESM 产物用无后缀相对导入（dynamiccolor/dynamic_color），
    // Node 解析不了；交给 Vite 转译一次就能正常加载。
    server: { deps: { inline: ['@material/material-color-utilities'] } },
  },
});
