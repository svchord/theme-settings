import UnoCSS from 'unocss/vite';
import { defineConfig } from 'vite';
import siyuan from 'vite-plugin-siyuan';

// 产物目录、产物名、public/ 监听、激活、校验、打包都由 siyuan() 负责。
export default defineConfig({
  plugins: [UnoCSS(), siyuan({ entry: 'src/index.ts' })],
  build: {
    sourcemap: false,
    target: 'es2022',
  },
});
