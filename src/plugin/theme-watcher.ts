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
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      callback();
    }, 150);
  };

  const headObserver = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes') {
        schedule();
        return;
      }
      for (const node of record.addedNodes) {
        if (node instanceof HTMLLinkElement && node.id === 'themeStyle') {
          schedule();
          return;
        }
      }
    }
  });
  headObserver.observe(document.head, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['href', 'id'],
  });

  const rootObserver = new MutationObserver(() => schedule());
  rootObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme-mode'] });

  return () => {
    headObserver.disconnect();
    rootObserver.disconnect();
    if (timer) clearTimeout(timer);
  };
}
