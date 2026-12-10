import { insertStyle, toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';
import menuAnimCss from './menu-anim.scss?inline';

/**
 * 菜单 / 子菜单进出场动画（内置功能，和主题解耦）。
 *
 * 宿主这几处拿不到样式钩子，只能劫持 menus.menu 这个单例的方法：
 *
 * - 进场：popup() 内部已经做完 setPopupPosition，返回时位置就是最终值，这时再打动画类，
 *   起点（transform-origin）才能按指针算——主题自己挂动画的话，起点会在动画跑到一半时
 *   才被改，看着就是从左上角长出来。
 * - 退场：remove() 内部是**先清空 items 再隐藏**，所以在调用原方法之前复制一份菜单，
 *   拿到的还是完整内容；不像 Element.prototype.remove 那样要动全局原型。
 * - 测量：setPopupPosition / resetPosition 用 getBoundingClientRect 量宽高，而 rect 含
 *   transform。测量那一下把 scale 钉成 1（data-theme-menu-measuring），否则菜单会被摆偏、
 *   items 的 max-height 会被写成 0.8×内容高。
 * - 子菜单：showSubMenu 同样按 rect 算 top 和 max-height，也在测量时钉 scale；宿主没有
 *   hideSubMenu，收起只体现为父项 --show 类移除，所以退场只能观察类变化后复制元素。
 *
 * 时长/曲线从菜单元素上读 --ts-menu-*（主题声明），读不到用下面的兜底，换主题照样有动画。
 */
const ENTER_DURATION = 420;
const EXIT_DURATION = 149;

const ENTERING_CLASS = 'theme-menu--entering';
const CLOSING_CLASS = 'theme-menu--closing';
const SUBMENU_CLOSING_CLASS = 'theme-submenu--closing';
const MEASURING_ATTR = 'data-theme-menu-measuring';
const CLONE_ATTR = 'data-theme-menu-clone';
const STYLE_ID = 'theme-settings-menu-anim';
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

let pointerX = 0;
let pointerY = 0;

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

function timingOf(el: HTMLElement): { enter: number; exit: number } {
  const cs = getComputedStyle(el);
  return {
    enter: parseDuration(cs.getPropertyValue('--ts-menu-enter-duration'), ENTER_DURATION),
    exit: parseDuration(cs.getPropertyValue('--ts-menu-exit-duration'), EXIT_DURATION),
  };
}

function setEntering(menu: HTMLElement, on: boolean): void {
  menu.classList.toggle(ENTERING_CLASS, on);
}

/**
 * 缩放中心就是指针落点（相对菜单左上角的像素），不是四选一的角。
 */
function placeOrigin(menu: HTMLElement): boolean {
  const rect = menu.getBoundingClientRect();
  if (rect.width < MIN_SIZE || rect.height < MIN_SIZE) return false;
  const x = Math.min(Math.round(rect.width), Math.max(0, Math.round(pointerX - rect.left)));
  const y = Math.min(Math.round(rect.height), Math.max(0, Math.round(pointerY - rect.top)));
  menu.style.transformOrigin = `${x}px ${y}px`;
  setEntering(menu, true);
  return true;
}

function clearClones(): void {
  for (const clone of document.querySelectorAll(`[${CLONE_ATTR}]`)) clone.remove();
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

/** 子菜单被 --show 隐藏时 display 直接变 none，先在缓存坐标上复制一份演退场。 */
function playSubmenuExit(submenu: HTMLElement, exitMs: number): void {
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

/** 复制一份菜单原地演退场；真的那份交给宿主照常处理。 */
function playExit(menu: HTMLElement, exitMs: number): void {
  setEntering(menu, false);
  clearClones();
  const rect = menu.getBoundingClientRect();
  if (rect.width < MIN_SIZE || rect.height < MIN_SIZE) return;

  const clone = menu.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.removeAttribute('style');
  clone.classList.remove(ENTERING_CLASS, 'fn__none');
  clone.classList.add(CLOSING_CLASS);
  clone.setAttribute(CLONE_ATTR, '');
  clone.setAttribute('aria-hidden', 'true');
  clone.style.cssText = [
    'position: fixed',
    `left: ${rect.left}px`,
    `top: ${rect.top}px`,
    `width: ${rect.width}px`,
    `height: ${rect.height}px`,
    `z-index: ${menu.style.zIndex || 1}`,
    `transform-origin: ${getComputedStyle(menu).transformOrigin}`,
    'margin: 0',
    'pointer-events: none',
  ].join('; ');

  const drop = () => clone.remove();
  clone.addEventListener('animationend', drop, { once: true });
  document.body.append(clone);
  window.setTimeout(drop, exitMs + 120);
}

export const menuAnimFeature: ThemeFeature = {
  id: 'menu-anim',
  mount(context) {
    insertStyle(STYLE_ID, menuAnimCss);

    const listener = (event: Event) => {
      const pointer = event as PointerEvent;
      if (typeof pointer.clientX !== 'number') return;
      pointerX = pointer.clientX;
      pointerY = pointer.clientY;
      if (pointer.target instanceof Element) {
        const submenu = pointer.target.closest('.b3-menu__submenu');
        if (submenu instanceof HTMLElement) cacheSubmenuGeometry(submenu);
      }
    };
    document.addEventListener('pointermove', listener, true);
    document.addEventListener('pointerdown', listener, true);

    /* 子菜单显示/隐藏都由父项的 --show 类驱动，且宿主没有可 patch 的收起方法。
     * 监听类变化：展示时记录几何和展开方向；收起时趁元素还在 DOM 里复制退场。 */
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
          playSubmenuExit(submenu, timingOf(submenu).exit);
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
      const patch = (
        name: string,
        build: (original: (...args: unknown[]) => unknown) => (...args: unknown[]) => unknown
      ) => {
        const original = menu[name];
        if (typeof original !== 'function') return;
        const wrapped = build(original as (...args: unknown[]) => unknown);
        menu[name] = wrapped;
        disposables.push(() => {
          menu[name] = original;
        });
      };
      const elementOf = (self: { element?: Element }) => (self.element instanceof HTMLElement ? self.element : null);

      /* 进场：popup 返回时位置已定，打类 + 按指针算起点。 */
      patch(
        'popup',
        (original) =>
          function popup(this: { element?: Element }, ...args: unknown[]) {
            const result = original.apply(this, args);
            const el = elementOf(this);
            if (el) {
              const { enter } = timingOf(el);
              if (placeOrigin(el)) {
                window.setTimeout(() => {
                  if (el.isConnected && !el.classList.contains('fn__none')) setEntering(el, false);
                }, enter + 32);
              }
            }
            return result;
          }
      );

      /* 退场：remove 内部先清空 items，所以在原方法之前复制。 */
      patch(
        'remove',
        (original) =>
          function remove(this: { element?: Element }, ...args: unknown[]) {
            const el = elementOf(this);
            if (el) playExit(el, timingOf(el).exit);
            return original.apply(this, args);
          }
      );

      /* 子菜单称量时也要把 scale 钉成 1：showSubMenu 用 getBoundingClientRect 算 top
       * 和 items 的 max-height，进场动画的缩放会把高度一起量小，位置就会跳。 */
      patch(
        'showSubMenu',
        (original) =>
          function showSubMenu(this: { element?: Element }, ...args: unknown[]) {
            const submenu = args[0];
            if (!(submenu instanceof HTMLElement)) return original.apply(this, args);
            const root = submenu.closest('.b3-menu');
            if (root?.classList.contains('b3-menu--fullscreen') || root?.classList.contains('b3-menu--sheet')) {
              return original.apply(this, args);
            }
            submenu.setAttribute(MEASURING_ATTR, '');
            try {
              return original.apply(this, args);
            } finally {
              submenu.removeAttribute(MEASURING_ATTR);
              cacheSubmenuGeometry(submenu);
              const item = submenu.parentElement;
              if (item instanceof HTMLElement) placeSubmenuOrigin(item, submenu);
            }
          }
      );

      /* 测量：量之前把 scale 钉成 1，量完立刻撤，动画不重放。 */
      for (const name of ['setPopupPosition', 'resetPosition']) {
        patch(
          name,
          (original) =>
            function measure(this: { element?: Element }, ...args: unknown[]) {
              const el = elementOf(this);
              const mark = !!el && el.classList.contains(ENTERING_CLASS);
              if (mark) el.setAttribute(MEASURING_ATTR, '');
              try {
                return original.apply(this, args);
              } finally {
                if (mark) el.removeAttribute(MEASURING_ATTR);
              }
            }
        );
      }
    }

    context.disposables.add(
      toDisposable(() => {
        document.removeEventListener('pointermove', listener, true);
        document.removeEventListener('pointerdown', listener, true);
        submenuObserver.disconnect();
        for (const undo of disposables) undo();
        clearClones();
      })
    );
  },
};
