import { themeNameFromHref } from '../config/load';

/**
 * 思源给主题 <link> 用了两个 id：第三方主题是 themeStyle，默认主题（daylight /
 * midnight）是 themeDefaultStyle，两者按当前主题互斥替换。只认前者的话，切到
 * 默认主题时这里会返回 null，配置被判为不存在、所有 feature 被 cleanup，
 * 插件等于整个失效。
 */
const THEME_LINK_IDS = ['themeStyle', 'themeDefaultStyle'];

function themeLink(): HTMLElement | null {
  for (const id of THEME_LINK_IDS) {
    const link = document.getElementById(id);
    if (link) return link;
  }
  return null;
}

export function currentThemeName(): string | null {
  return themeNameFromHref(themeLink()?.getAttribute('href') ?? null);
}

/** 思源当前界面语言，决定 i18n 文案取哪一条。 */
export function currentLang(): string {
  return window.siyuan?.config?.appearance?.lang ?? 'zh-CN';
}

/** 主题切换会换掉主题 link 的 href（或整块替换节点），明暗切换会改 data-theme-mode。 */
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

  /* 只盯当前那一个主题 link。head 里别的元素改 href/id（插件注入的 link、样式节点
   * 重建）跟主题无关，一并当成主题变化会触发无谓的 refresh。
   * 切换默认主题时节点会从 #themeStyle 换成 #themeDefaultStyle（或反向），
   * 两者都要能接管观察，否则切过去之后再也不会有回调。 */
  const watchLink = (): void => {
    const link = themeLink();
    if (link === watchedLink) return;
    linkObserver?.disconnect();
    watchedLink = link;
    if (!link) return;
    linkObserver = new MutationObserver(schedule);
    linkObserver.observe(link, { attributes: true, attributeFilter: ['href', 'id'] });
  };

  const headObserver = new MutationObserver(() => {
    /* 只有主题 link 这个节点被换掉才算换主题。 */
    if (themeLink() === watchedLink) return;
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
