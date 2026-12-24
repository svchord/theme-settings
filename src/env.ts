import type { SettingValues } from './config/types';

/**
 * 运行时环境值：来自宿主、只读、不落盘。
 *
 * 和配置项的区别是根本性的：配置项是用户的选择，存在插件自己的 store 里；
 * 环境值是宿主的客观状态，每次求值现算。混在一起会出现「用户选的」和
 * 「环境逼的」分不清的情况，所以单独走一条通道，键统一带 `env.` 前缀。
 *
 * 命名借自 VS Code 的 context keys（`setContext` + `when` 子句）——
 * 本插件的 feature 挂载、showWhen 本来就是同一套 `when` 语义。
 */
/** 环境值的键前缀，用来和配置项 id 区分。 */
export const ENV_PREFIX = 'env.';

export const ENV_TOOLBAR_MERGE = 'env.toolbarMerge';
export const ENV_THEME_MODE = 'env.themeMode';
export const ENV_PLATFORM = 'env.platform';

const PLATFORMS = ['windows', 'linux', 'mac', 'android', 'ios', 'harmony'] as const;

/** 条件表可引用的环境值及其合法取值，用于配置解析期拦截拼写错误。 */
export const ENV_ALLOWED_VALUES: Readonly<Record<string, readonly (string | boolean)[]>> = {
  [ENV_TOOLBAR_MERGE]: [true, false],
  [ENV_THEME_MODE]: ['light', 'dark'],
  [ENV_PLATFORM]: PLATFORMS,
};

/** 宿主的明暗写在 <html data-theme-mode>，值域 light / dark，切换时不重载页面。 */
function readThemeMode(): string {
  if (typeof document === 'undefined') return 'light';
  return document.documentElement.getAttribute('data-theme-mode') === 'dark' ? 'dark' : 'light';
}

/** 平台写在 body 的 body--<platform> 类上，和宿主样式使用同一套判定。 */
function readPlatform(): string {
  if (typeof document === 'undefined') return '';
  const classes = document.body.classList;
  return PLATFORMS.find((platform) => classes.contains('body--' + platform)) ?? '';
}

export function readEnv(): SettingValues {
  /* 宿主的「顶栏融合」只体现在 body class 上，切开关时它只改这个 class
     （见主程序里的 F()：toggle class + 重渲染），不重载页面，所以这是最可靠的信号。 */
  const merged = typeof document !== 'undefined' && document.body.classList.contains('body--toolbar-hide');
  return {
    [ENV_TOOLBAR_MERGE]: merged,
    [ENV_THEME_MODE]: readThemeMode(),
    [ENV_PLATFORM]: readPlatform(),
  };
}

/**
 * 监听环境变化。顶栏融合和平台改 body 的 class，明暗改 <html> 的
 * data-theme-mode。都只改属性、不重载页面，所以盯属性就够，不需要轮询。
 */
export function watchEnv(onChange: (env: SettingValues) => void): () => void {
  if (typeof MutationObserver === 'undefined') return () => {};
  let previous = readEnv();
  const observer = new MutationObserver(() => {
    const next = readEnv();
    if (Object.keys(previous).every((key) => next[key] === previous[key])) return;
    previous = next;
    onChange(next);
  });
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme-mode'] });
  return () => observer.disconnect();
}
