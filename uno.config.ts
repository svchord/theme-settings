import { defineConfig, presetWind3, transformerDirectives } from 'unocss';

/**
 * 思源原生颜色的 UnoCSS 映射。
 *
 * 插件跨主题，只能用宿主的 --b3-* 变量，不能像主题那样自建 --rc-* 令牌。
 * <alpha-value> 占位符必须保留：它让 bg-on-background/8 这类写法能把透明度
 * 真正注入 color-mix，直接写 var(--b3-theme-*) 会让 /8 和 /12 生成同一个颜色。
 */
const color = (variable: string) =>
  `color-mix(in oklab, var(${variable}) calc(<alpha-value> * 100%), transparent)`;

export default defineConfig({
  presets: [presetWind3()],
  transformers: [transformerDirectives()],
  theme: {
    colors: {
      surface: color('--b3-theme-background'),
      'on-surface': color('--b3-theme-on-surface'),
      'on-background': color('--b3-theme-on-background'),
    },
  },
  content: {
    filesystem: ['src/**/*.scss'],
    pipeline: { include: [/\.scss$/] },
  },
});
