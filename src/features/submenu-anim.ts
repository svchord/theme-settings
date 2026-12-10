import { insertStyle, toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';
import submenuAnimCss from './submenu-anim.scss?inline';

/**
 * 子菜单进出场动画（独立 feature，依赖根菜单动画）。
 *
 * 宿主没有 hideSubMenu：收起只体现为父项的 --show 类移除，而 display 会立即变 none；
 * 所以退场只能在类变化时复制一份子菜单演完退场。showSubMenu 是官方方法，进场测量
 * 仍然走它，并在测量期间把 scale 钉成 1。
 */
const EXIT_DURATION = 149;
const SUBMENU_CLOSING_CLASS = 'theme-submenu--closing';
const MEASURING_ATTR = 'data-theme-menu-measuring';
const CLONE_ATTR = 'data-theme-menu-clone';
const STYLE_ID = 'theme-settings-submenu-anim';
const MIN_SIZE = 8;

interface SubmenuGeometry {
  left: number;
  top: number;
  width: number;
  height: number;
  zIndex: string;
  transformOrigin: string;
  display: string;
}

/* 子菜单被 --show 隐藏后拿不到 rect，退场克隆必须用显示期间缓存的几何。 */
const submenuGeometry = new WeakMap<HTMLElement, SubmenuGeometry>();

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

function cacheSubmenuGeometry(submenu: HTMLElement): void {
  const rect = submenu.getBoundingClientRect();
  /* 进场动画期间 rect 含 scale，用布局尺寸和宿主写的 left/top，退场克隆才不会被缩小。 */
  const width = submenu.offsetWidth;
  const height = submenu.offsetHeight;
  if (width < MIN_SIZE || height < MIN_SIZE) return;
  const left = Number.parseFloat(submenu.style.left) || rect.left;
  const top = Number.parseFloat(submenu.style.top) || rect.top;
  const cs = getComputedStyle(submenu);
  submenuGeometry.set(submenu, {
    left,
    top,
    width,
    height,
    zIndex: submenu.style.zIndex || cs.zIndex,
    transformOrigin: cs.transformOrigin,
    display: cs.display,
  });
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

function clearSubmenuClones(): void {
  for (const clone of document.querySelectorAll(`[${CLONE_ATTR}]`)) {
    if (clone.classList.contains(SUBMENU_CLOSING_CLASS)) clone.remove();
  }
}

/** 子菜单被 --show 隐藏时 display 直接变 none，先在缓存坐标上复制一份演退场。 */
function playSubmenuExit(submenu: HTMLElement, exitMs: number): void {
  clearSubmenuClones();
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const geometry = submenuGeometry.get(submenu);
  if (!geometry) return;

  const clone = submenu.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.removeAttribute('style');
  clone.classList.add(SUBMENU_CLOSING_CLASS);
  clone.setAttribute(CLONE_ATTR, '');
  clone.setAttribute('aria-hidden', 'true');
  clone.style.cssText = [
    'position: fixed',
    `left: ${geometry.left}px`,
    `top: ${geometry.top}px`,
    `width: ${geometry.width}px`,
    `height: ${geometry.height}px`,
    `z-index: ${geometry.zIndex || 1}`,
    `transform-origin: ${geometry.transformOrigin}`,
    `display: ${geometry.display || 'block'}`,
    'pointer-events: none',
  ].join('; ');
  clone.style.setProperty('--ts-menu-exit-duration', `${exitMs}ms`);

  const drop = () => clone.remove();
  clone.addEventListener('animationend', drop, { once: true });
  document.body.append(clone);
  window.setTimeout(drop, exitMs + 120);
}

export const submenuAnimFeature: ThemeFeature = {
  id: 'submenu-anim',
  mount(context) {
    context.disposables.add(insertStyle(STYLE_ID, submenuAnimCss));

    const listener = (event: Event) => {
      const target = event.target;
      if (target instanceof Element) {
        const submenu = target.closest('.b3-menu__submenu');
        if (submenu instanceof HTMLElement) cacheSubmenuGeometry(submenu);
      }
    };
    document.addEventListener('pointermove', listener, true);
    document.addEventListener('pointerdown', listener, true);

    /* 子菜单显示/隐藏都由父项的 --show 类驱动，且宿主没有可 patch 的收起方法。 */
    const submenuObserver = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        const item = mutation.target;
        if (!(item instanceof HTMLElement) || !item.classList.contains('b3-menu__item') || !item.isConnected) continue;
        const root = item.closest('.b3-menu');
        if (root?.classList.contains('b3-menu--fullscreen') || root?.classList.contains('b3-menu--sheet')) continue;
        const wasShown = (mutation.oldValue ?? '').split(/\s+/).includes('b3-menu__item--show');
        const isShown = item.classList.contains('b3-menu__item--show');
        if (wasShown === isShown) continue;
        const submenu = item.querySelector(':scope > .b3-menu__submenu');
        if (!(submenu instanceof HTMLElement)) continue;
        if (isShown) {
          cacheSubmenuGeometry(submenu);
          placeSubmenuOrigin(item, submenu);
          /* showSubMenu 在类变更之后才写 left/top，下一帧再缓存一次才能拿到稳定几何。 */
          window.requestAnimationFrame(() => {
            if (!item.isConnected || !item.classList.contains('b3-menu__item--show')) return;
            cacheSubmenuGeometry(submenu);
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
            cacheSubmenuGeometry(submenu);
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
        document.removeEventListener('pointermove', listener, true);
        document.removeEventListener('pointerdown', listener, true);
        submenuObserver.disconnect();
        for (const undo of disposables) undo();
        clearSubmenuClones();
      })
    );
  },
};
