import { themeNameFromHref } from '../config/load';

export function currentThemeName(): string | null {
  return themeNameFromHref(document.getElementById('themeStyle')?.getAttribute('href') ?? null);
}

/** 思源当前界面语言，决定 i18n 文案取哪一条。 */
export function currentLang(): string {
  return window.siyuan?.config?.appearance?.lang ?? 'zh-CN';
}

/** 主题切换会换掉 themeStyle 的 href（或整块替换 link），明暗切换会改 data-theme-mode。 */
export function watchThemeChange(callback: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let linkObserver: MutationObserver | undefined;
  let watchedLink: HTMLElement | null = null;

  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      callback();
    }, 150);
  };

  /* 只盯 #themeStyle 自己。head 里别的元素改 href/id（插件注入的 link、样式节点
   * 重建）跟主题无关，一并当成主题变化会触发无谓的 refresh。 */
  const watchLink = (): void => {
    const link = document.getElementById('themeStyle');
    if (link === watchedLink) return;
    linkObserver?.disconnect();
    watchedLink = link;
    if (!link) return;
    linkObserver = new MutationObserver(schedule);
    linkObserver.observe(link, { attributes: true, attributeFilter: ['href', 'id'] });
  };

  const headObserver = new MutationObserver(() => {
    /* 只有 themeStyle 这个节点被换掉才算换主题。 */
    if (document.getElementById('themeStyle') === watchedLink) return;
    watchLink();
    schedule();
  });
  headObserver.observe(document.head, { childList: true, subtree: true });
  watchLink();

  const rootObserver = new MutationObserver(() => schedule());
  rootObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme-mode'] });

  return () => {
    headObserver.disconnect();
    linkObserver?.disconnect();
    rootObserver.disconnect();
    if (timer) clearTimeout(timer);
  };
}
