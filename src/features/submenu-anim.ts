import { insertStyle, toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';
import submenuAnimCss from './submenu-anim.scss?inline';

/**
 * 子菜单进出场动画（独立 feature，依赖根菜单动画）。
 *
 * 宿主没有 hideSubMenu：收起只体现为父项的 --show 类移除，而 display 会立即变 none；
 * 所以退场直接给原来的子菜单挂 closing 类，让它在原位演完——不能克隆到 body：
 * 克隆脱离 .b3-menu 后主题选择器不命中，padding/items 布局会和原位不一致，底部会多出空白。
 */
const EXIT_DURATION = 149;
const SUBMENU_CLOSING_CLASS = 'theme-submenu--closing';
const MEASURING_ATTR = 'data-theme-menu-measuring';
const STYLE_ID = 'theme-settings-submenu-anim';
const MIN_SIZE = 8;

/** 把 CSS 时间值（"420ms" / "0.42s"）转成毫秒。 */
function parseDuration(raw: string, fallback: number): number {
  const value = raw.trim();
  if (!value) return fallback;
  const num = Number.parseFloat(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return value.endsWith('ms') ? num : num * 1000;
}

function exitDurationOf(submenu: HTMLElement): number {
  return parseDuration(getComputedStyle(submenu).getPropertyValue('--ts-menu-exit-duration'), EXIT_DURATION);
}

/**
 * 子菜单紧贴父项左右展开，缩放中心只取横向锚点；纵向固定顶边。
 * 若纵向也跟着指针走，scale 过程中 top 会漂移 1~2px，hover 看起来像上下跳。
 */
function placeSubmenuOrigin(item: HTMLElement, submenu: HTMLElement): void {
  const itemRect = item.getBoundingClientRect();
  const left = Number.parseFloat(submenu.style.left) || submenu.getBoundingClientRect().left;
  if (submenu.offsetWidth < MIN_SIZE || submenu.offsetHeight < MIN_SIZE) return;
  const x = left < itemRect.left ? submenu.offsetWidth : 0;
  submenu.style.setProperty('--ts-submenu-origin', `${x}px 0px`);
}

/** 在原元素上退场；原元素仍在 .b3-menu 里，主题的 padding/items 布局才和展开时一致。 */
function playSubmenuExit(submenu: HTMLElement, exitMs: number): void {
  if (!submenu.isConnected) return;
  submenu.classList.remove(SUBMENU_CLOSING_CLASS);
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  /* 强制一次回流，连续快速切换时重新触发同一套 keyframes。 */
  void submenu.offsetWidth;
  submenu.style.setProperty('--ts-menu-exit-duration', `${exitMs}ms`);
  submenu.classList.add(SUBMENU_CLOSING_CLASS);

  const done = (event?: AnimationEvent) => {
    if (event && event.target !== submenu) return;
    submenu.classList.remove(SUBMENU_CLOSING_CLASS);
    submenu.style.removeProperty('--ts-menu-exit-duration');
  };
  submenu.addEventListener('animationend', done);
  window.setTimeout(() => {
    submenu.removeEventListener('animationend', done);
    done();
  }, exitMs + 120);
}

export const submenuAnimFeature: ThemeFeature = {
  id: 'submenu-anim',
  mount(context) {
    context.disposables.add(insertStyle(STYLE_ID, submenuAnimCss));

    /* 子菜单显示/隐藏都由父项的 --show 类驱动，且宿主没有可 patch 的收起方法。 */
    const submenuObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        const item = mutation.target;
        if (!(item instanceof HTMLElement) || !item.classList.contains('b3-menu__item') || !item.isConnected) continue;
        const root = item.closest('.b3-menu');
        if (root?.classList.contains('b3-menu--fullscreen') || root?.classList.contains('b3-menu--sheet')) continue;
        if (root && root.classList.contains('theme-menu--closing')) continue;
        const wasShown = (mutation.oldValue ?? '').split(/\s+/).includes('b3-menu__item--show');
        const isShown = item.classList.contains('b3-menu__item--show');
        if (wasShown === isShown) continue;
        const submenu = item.querySelector(':scope > .b3-menu__submenu');
        if (!(submenu instanceof HTMLElement)) continue;
        if (isShown) {
          submenu.classList.remove(SUBMENU_CLOSING_CLASS);
          submenu.style.removeProperty('--ts-menu-exit-duration');
          placeSubmenuOrigin(item, submenu);
          /* showSubMenu 在类变更之后才写 left/top，下一帧再校正一次才能拿到稳定几何。 */
          window.requestAnimationFrame(() => {
            if (!item.isConnected || !item.classList.contains('b3-menu__item--show')) return;
            placeSubmenuOrigin(item, submenu);
          });
        } else {
          playSubmenuExit(submenu, exitDurationOf(submenu));
        }
      }
    });
    submenuObserver.observe(document.body, {
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
      attributeOldValue: true,
    });

    const menu = window.siyuan?.menus?.menu as unknown as Record<string, unknown> | undefined;
    const disposables: (() => void)[] = [];
    if (menu) {
      const originalShowSubMenu = menu.showSubMenu;
      if (typeof originalShowSubMenu === 'function') {
        const wrapped = function showSubMenu(this: { element?: Element }, ...args: unknown[]) {
          const submenu = args[0];
          if (!(submenu instanceof HTMLElement)) return originalShowSubMenu.apply(this, args);
          const root = submenu.closest('.b3-menu');
          if (root?.classList.contains('b3-menu--fullscreen') || root?.classList.contains('b3-menu--sheet')) {
            return originalShowSubMenu.apply(this, args);
          }
          submenu.setAttribute(MEASURING_ATTR, '');
          try {
            return originalShowSubMenu.apply(this, args);
          } finally {
            submenu.removeAttribute(MEASURING_ATTR);
            const item = submenu.parentElement;
            if (item instanceof HTMLElement) placeSubmenuOrigin(item, submenu);
          }
        };
        menu.showSubMenu = wrapped;
        disposables.push(() => {
          menu.showSubMenu = originalShowSubMenu;
        });
      }
    }

    context.disposables.add(
      toDisposable(() => {
        submenuObserver.disconnect();
        for (const undo of disposables) undo();
        document.querySelectorAll(`.b3-menu__submenu.${SUBMENU_CLOSING_CLASS}`).forEach((submenu) => {
          submenu.classList.remove(SUBMENU_CLOSING_CLASS);
          (submenu as HTMLElement).style.removeProperty('--ts-menu-exit-duration');
        });
      })
    );
  },
};
