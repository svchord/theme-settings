import { menuDuration, motionFrame, onFadeOut, startFrom } from './motion';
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
const SUBMENU_ENTERING_CLASS = 'theme-submenu--entering';
const SUBMENU_CLOSING_CLASS = 'theme-submenu--closing';
const ROOT_ENTERING_CLASS = 'theme-menu--entering';
const MEASURING_ATTR = 'data-theme-menu-measuring';
const STYLE_ID = 'theme-settings-submenu-anim';
const MIN_SIZE = 8;

/**
 * 根菜单进场时带着 scale，会把 position:fixed 的包含块从视口换成菜单本身：
 * showSubMenu 写进去的视口坐标被当成菜单内坐标，子菜单直接飞出屏幕（实测偏出菜单的 left 值）。
 *
 * 用 data-theme-menu-measuring 把 scale 钉成 1 没用——只要 scale/transform 不是 none
 * （哪怕值是 1）就仍然是包含块。唯一可靠的做法是让根菜单的缩放动画当场结束。
 *
 * 语义上也说得通：鼠标已经移到子菜单项上，说明用户已经找到了目标，进场动画没有意义了。
 */
function finishRootEntry(root: Element | null): void {
  if (!root) return;
  if (root.classList.contains(ROOT_ENTERING_CLASS)) root.classList.remove(ROOT_ENTERING_CLASS);
}

/**
 * 宿主 showSubMenu 里把子菜单上移 9px 对齐首项，这个 9 是写死的
 * （默认 padding-top 8px + 首项 margin-top 1px）。主题按 M3 把子菜单 padding 收到 4px、
 * 首项 margin 归零，实际偏移只剩 4px，首项就会比父项高 5px。
 * 这里按真实内容偏移把差值补回去，而不是改主题 padding——4px 是对称的，改 padding 会歪。
 */
function alignSubmenu(item: HTMLElement, submenu: HTMLElement): void {
  const itemsElement = submenu.querySelector(':scope > .b3-menu__items');
  const firstItem = itemsElement?.firstElementChild;
  if (!(firstItem instanceof HTMLElement)) return;
  const currentTop = Number.parseFloat(submenu.style.top);
  if (!Number.isFinite(currentTop)) return;
  const itemTop = item.getBoundingClientRect().top;
  const offset = firstItem.getBoundingClientRect().top - submenu.getBoundingClientRect().top;
  const target = itemTop - offset;
  /* 宿主在贴近顶栏/底部时会夹紧 top，那种情况下再平移会把子菜单顶出可视区。 */
  if (Math.abs(currentTop - (itemTop - 9)) > 1) return;
  submenu.style.top = `${target}px`;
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

export const submenuAnimFeature: ThemeFeature = {
  id: 'submenu-anim',
  mount(context) {
    context.disposables.add(insertStyle(STYLE_ID, submenuAnimCss));

    const exits = new Map<HTMLElement, () => void>();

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
        const frame = !isShown || exits.has(submenu) ? motionFrame(submenu) : undefined;
        exits.get(submenu)?.();
        submenu.classList.remove(SUBMENU_ENTERING_CLASS);
        startFrom(submenu);
        if (isShown) {
          finishRootEntry(root);
          placeSubmenuOrigin(item, submenu);
          if (menuDuration(submenu, 'enter')) {
            startFrom(submenu, frame);
            submenu.classList.add(SUBMENU_ENTERING_CLASS);
          }
          /* showSubMenu 在类变更之后才写 left/top，下一帧再校正一次才能拿到稳定几何。 */
          window.requestAnimationFrame(() => {
            if (context.disposables.disposed || !item.isConnected || !item.classList.contains('b3-menu__item--show'))
              return;
            alignSubmenu(item, submenu);
            placeSubmenuOrigin(item, submenu);
          });
        } else {
          const duration = menuDuration(submenu, 'exit');
          if (!duration) continue;
          startFrom(submenu, frame);
          submenu.classList.add(SUBMENU_CLOSING_CLASS);
          exits.set(
            submenu,
            onFadeOut(submenu, duration, () => {
              submenu.classList.remove(SUBMENU_CLOSING_CLASS);
              startFrom(submenu);
              exits.delete(submenu);
            })
          );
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
          /* 根菜单的 scale 必须在宿主量 subMenuRect 之前就钉住，否则宽高也是缩放后的。 */
          finishRootEntry(root);
          submenu.setAttribute(MEASURING_ATTR, '');
          try {
            return originalShowSubMenu.apply(this, args);
          } finally {
            submenu.removeAttribute(MEASURING_ATTR);
            const item = submenu.parentElement;
            if (item instanceof HTMLElement) {
              alignSubmenu(item, submenu);
              placeSubmenuOrigin(item, submenu);
            }
          }
        };
        menu.showSubMenu = wrapped;
        disposables.push(() => {
          if (menu.showSubMenu === wrapped) menu.showSubMenu = originalShowSubMenu;
        });
      }
    }

    context.disposables.add(
      toDisposable(() => {
        submenuObserver.disconnect();
        for (const undo of disposables) undo();
        for (const finish of exits.values()) finish();
        for (const submenu of document.querySelectorAll<HTMLElement>('.b3-menu__submenu')) {
          submenu.classList.remove(SUBMENU_ENTERING_CLASS);
          startFrom(submenu);
          submenu.style.removeProperty('--ts-submenu-origin');
        }
      })
    );
  },
};
