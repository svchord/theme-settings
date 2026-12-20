import { menuDuration, startFrom } from './motion';
import {
  ENTERING_CLASS,
  MEASURING_ATTR,
  placeMenuOrigin,
  playMenuExit,
  trackMenuPointer,
  type MenuExit,
} from './menu-motion';
import { mountMenuPopups } from './menu-popup';
import { insertStyle, toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';
import menuAnimCss from './menu-anim.scss?inline';

/**
 * 宿主共享菜单的进出场动画（内置功能，和主题解耦）。子菜单是独立的 submenu-anim feature。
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
 * 插件自定义浮层走 menu-popup 的通用协议，共用 menu-motion 的运动原语。
 * 时长/曲线从菜单元素上读 --ts-menu-*（主题声明），读不到用 motion.ts 的兜底，
 * 换主题照样有动画。
 */
const STYLE_ID = 'theme-settings-menu-anim';

function setEntering(menu: HTMLElement, on: boolean): void {
  menu.classList.toggle(ENTERING_CLASS, on);
}

export const menuAnimFeature: ThemeFeature = {
  id: 'menu-anim',
  mount(context) {
    context.disposables.add(insertStyle(STYLE_ID, menuAnimCss));
    const stopPointer = trackMenuPointer();
    context.disposables.add(mountMenuPopups());

    const menu = window.siyuan?.menus?.menu as unknown as Record<string, unknown> | undefined;
    const disposables: (() => void)[] = [];
    let endEntry: (() => void) | undefined;
    let exit: MenuExit | undefined;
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
              if (duration && placeMenuOrigin(el, exit?.clone)) {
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
              exit = playMenuExit(el);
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
        stopPointer();
        for (const undo of disposables) undo();
        endEntry?.();
        exit?.finish();
      })
    );
  },
};
