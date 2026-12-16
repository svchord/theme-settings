import { menuDuration, motionFrame, onFadeOut, startFrom } from './motion';
import { insertStyle, toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';
import menuAnimCss from './menu-anim.scss?inline';

/**
 * 根菜单 / select 下拉动画（内置功能，和主题解耦）。子菜单是独立的 submenu-anim feature。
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
 *
 * 时长/曲线从菜单元素上读 --ts-menu-*（主题声明），读不到用 motion.ts 的兜底，
 * 换主题照样有动画。
 */
const ENTERING_CLASS = 'theme-menu--entering';
const CLOSING_CLASS = 'theme-menu--closing';
const MEASURING_ATTR = 'data-theme-menu-measuring';
const CLONE_ATTR = 'data-theme-menu-clone';
const STYLE_ID = 'theme-settings-menu-anim';
const MIN_SIZE = 8;

let pointerX = 0;
let pointerY = 0;

function setEntering(menu: HTMLElement, on: boolean): void {
  menu.classList.toggle(ENTERING_CLASS, on);
}

/**
 * 缩放中心就是指针落点（相对菜单左上角的像素），不是四选一的角。
 */
function placeOrigin(menu: HTMLElement, closing?: HTMLElement): boolean {
  const rect = menu.getBoundingClientRect();
  if (rect.width < MIN_SIZE || rect.height < MIN_SIZE) return false;
  const x = Math.min(Math.round(rect.width), Math.max(0, Math.round(pointerX - rect.left)));
  const y = Math.min(Math.round(rect.height), Math.max(0, Math.round(pointerY - rect.top)));
  menu.style.transformOrigin = `${x}px ${y}px`;
  if (
    closing?.isConnected &&
    Math.abs(parseFloat(closing.style.left) - rect.left) < 1 &&
    Math.abs(parseFloat(closing.style.top) - rect.top) < 1
  ) {
    const frame = motionFrame(closing);
    startFrom(menu, frame);
    menu.style.transformOrigin = frame.transformOrigin;
  }
  setEntering(menu, true);
  return true;
}

/** 宿主 remove 会同步清空内容，退场只能保留当时的快照。 */
function playExit(menu: HTMLElement) {
  const exitMs = menuDuration(menu, 'exit');
  if (!exitMs || menu.matches('.b3-menu--fullscreen,.b3-menu--sheet,.fn__none')) return;
  const frame = motionFrame(menu);
  // 只在撤掉入场后量布局盒，否则复制出来的宽高还会被缩放一次。
  setEntering(menu, false);
  const rect = menu.getBoundingClientRect();
  if (rect.width < MIN_SIZE || rect.height < MIN_SIZE) return;

  const clone = menu.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.removeAttribute('style');
  clone.classList.remove(ENTERING_CLASS, 'fn__none');
  clone.classList.add(CLOSING_CLASS);
  /* 子菜单可能正处在自己的退场里；克隆里再演一次会在根菜单退场上叠一层动效。 */
  for (const submenu of clone.querySelectorAll<HTMLElement>('.theme-submenu--closing, .theme-submenu--entering')) {
    submenu.classList.remove('theme-submenu--closing', 'theme-submenu--entering');
    startFrom(submenu);
    submenu.style.removeProperty('--ts-menu-exit-duration');
  }
  clone.setAttribute(CLONE_ATTR, '');
  clone.setAttribute('aria-hidden', 'true');
  clone.style.cssText = [
    'position: fixed',
    `--ts-menu-exit-duration: ${exitMs}ms`,
    `left: ${rect.left}px`,
    `top: ${rect.top}px`,
    `width: ${rect.width}px`,
    `height: ${rect.height}px`,
    `z-index: ${menu.style.zIndex || 1}`,
    `transform-origin: ${frame.transformOrigin}`,
    'margin: 0',
    'pointer-events: none',
  ].join('; ');

  startFrom(clone, frame);
  document.body.append(clone);
  return { clone, finish: onFadeOut(clone, exitMs, () => clone.remove()) };
}

export const menuAnimFeature: ThemeFeature = {
  id: 'menu-anim',
  mount(context) {
    context.disposables.add(insertStyle(STYLE_ID, menuAnimCss));

    const listener = (event: Event) => {
      const pointer = event as PointerEvent;
      if (typeof pointer.clientX !== 'number') return;
      pointerX = pointer.clientX;
      pointerY = pointer.clientY;
    };
    document.addEventListener('pointermove', listener, true);
    document.addEventListener('pointerdown', listener, true);

    const menu = window.siyuan?.menus?.menu as unknown as Record<string, unknown> | undefined;
    const disposables: (() => void)[] = [];
    let endEntry: (() => void) | undefined;
    let exit: ReturnType<typeof playExit>;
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
          if (menu[name] === wrapped) menu[name] = original;
        });
      };
      const elementOf = (self: { element?: Element }) => (self.element instanceof HTMLElement ? self.element : null);

      /* 进场：popup 返回时位置已定，打类 + 按指针算起点。 */
      patch(
        'popup',
        (original) =>
          function popup(this: { element?: Element }, ...args: unknown[]) {
            endEntry?.();
            const result = original.apply(this, args);
            const el = elementOf(this);
            if (el && !el.matches('.b3-menu--fullscreen,.b3-menu--sheet,.fn__none')) {
              const duration = menuDuration(el, 'enter');
              const origin = el.style.transformOrigin;
              if (duration && placeOrigin(el, exit?.clone)) {
                const finish = () => {
                  setEntering(el, false);
                  startFrom(el);
                };
                const timer = window.setTimeout(finish, duration + 32);
                endEntry = () => {
                  window.clearTimeout(timer);
                  finish();
                  el.style.transformOrigin = origin;
                  endEntry = undefined;
                };
              }
            }
            exit?.finish();
            exit = undefined;
            return result;
          }
      );

      /* 退场：remove 内部先清空 items，所以在原方法之前复制。 */
      patch(
        'remove',
        (original) =>
          function remove(this: { element?: Element }, ...args: unknown[]) {
            const el = elementOf(this);
            if (el && !el.classList.contains('fn__none')) {
              exit?.finish();
              exit = playExit(el);
            }
            endEntry?.();
            return original.apply(this, args);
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
        for (const undo of disposables) undo();
        endEntry?.();
        exit?.finish();
      })
    );
  },
};
