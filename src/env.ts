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

export function readEnv(): SettingValues {
  /* 宿主的「顶栏融合」只体现在 body class 上，切开关时它只改这个 class
     （见主程序里的 F()：toggle class + 重渲染），不重载页面，所以这是最可靠的信号。 */
  const merged = typeof document !== 'undefined' && document.body.classList.contains('body--toolbar-hide');
  return { [ENV_TOOLBAR_MERGE]: merged };
}

/**
 * 监听环境变化。宿主切「顶栏融合」只改 body 的 class，所以盯 class 属性就够，
 * 不需要轮询。
 */
export function watchEnv(onChange: () => void): () => void {
  if (typeof MutationObserver === 'undefined') return () => {};
  let previous = JSON.stringify(readEnv());
  const observer = new MutationObserver(() => {
    const next = JSON.stringify(readEnv());
    if (next === previous) return;
    previous = next;
    onChange();
  });
  observer.observe(document.body, { attributes: true, attributeFilter: ['class'] });
  return () => observer.disconnect();
}
