import { themeNameFromHref } from '../config/load';
import { watchMutations } from '../dom-mutation';

/**
 * 第三方主题 link 的 id 是 themeStyle，默认主题 link 是 themeDefaultStyle。
 * 第三方主题生效时两者可能同时存在于 head（daylight 节点常驻、themeStyle 在前），
 * 因此优先取 themeStyle；切到默认主题移除 themeStyle 后回落 themeDefaultStyle。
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

/** 主题切换会换掉主题 link 的 href（或整块替换节点）。 */
export function watchThemeChange(callback: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watchedLink: HTMLElement | null = null;

  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      callback();
    }, 150);
  };

  const linkHandle = watchMutations({
    attributes: true,
    attributeFilter: ['href', 'id'],
    onRecords() {
      watchLink();
      schedule();
    },
  });

  /* 只盯当前那一个主题 link。head 里别的元素改 href/id（插件注入的 link、样式节点
   * 重建）跟主题无关，一并当成主题变化会触发无谓的 refresh。
   * 切换默认主题时节点会从 #themeStyle 换成 #themeDefaultStyle（或反向），
   * 两者都要能接管观察，否则切过去之后再也不会有回调。 */
  const watchLink = (): void => {
    const link = themeLink();
    if (link === watchedLink) return;
    linkHandle.disconnect();
    watchedLink = link;
    if (!link) return;
    linkHandle.observe(link);
  };

  const headHandle = watchMutations({
    childList: true,
    subtree: true,
    onRecords() {
      /* 只有主题 link 这个节点被换掉才算换主题。 */
      if (themeLink() === watchedLink) return;
      watchLink();
      schedule();
    },
  });
  headHandle.observe(document.head);
  watchLink();

  return () => {
    headHandle.dispose();
    linkHandle.dispose();
    if (timer) clearTimeout(timer);
  };
}
