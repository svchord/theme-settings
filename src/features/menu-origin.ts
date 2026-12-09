import { addDisposableListener } from '../dom';
import { toDisposable, type DisposableStore } from '../lifecycle';
import type { ThemeFeature } from './types';

/**
 * 菜单缩放的起点贴着触发它的指针。
 *
 * 主题侧给 .b3-menu 写的是 top left 兜底；菜单从指针上方/左侧弹出时，从左上角长出来很怪。
 *
 * 为什么不用 MutationObserver 一次性算：宿主是 append 之后才写 left/top，插入那一帧读到的
 * rect 还在 (0,0)；而且菜单有时是延后建的（顶栏按钮要等一次布局）。这里改成
 * 指针坐标 + 多次延迟扫描：菜单一出现就按指针位置补一次 transform-origin。
 */
const MENU_SELECTOR = '.b3-menu';
const MARK = 'data-theme-menu-origin';
const MIN_SIZE = 8;
/** 菜单可能延后创建（顶栏按钮要等一次布局），隔一段时间再扫几次。 */
const SCAN_DELAYS = [0, 16, 50, 120, 300];

let pointerX = 0;
let pointerY = 0;
let seenPointer = false;

const ENTERING_CLASS = 'theme-menu--entering';
const CLOSING_CLASS = 'theme-menu--closing';
const CLOSING = 'data-theme-menu-closing';
const EXIT_MS = 149;

function placeOrigin(menu: HTMLElement): void {
  const rect = menu.getBoundingClientRect();
  if (rect.width < MIN_SIZE || rect.height < MIN_SIZE) return;
  const vertical = pointerY < rect.top + rect.height / 2 ? 'top' : 'bottom';
  const horizontal = pointerX < rect.left + rect.width / 2 ? 'left' : 'right';
  menu.style.transformOrigin = vertical + ' ' + horizontal;
  /* 进场动画由插件打类触发，而不是主题无条件挂在 .b3-menu 上：
     宿主先 append、后写 left/top，只有等 rect 可用之后才知道起点在哪；
     主题自己开动画的话，起点会在动画跑到一半时才被改，看着就是「从左上角长出来」。 */
  menu.classList.add(ENTERING_CLASS);
  menu.setAttribute(MARK, '');
}

/**
 * 宿主关菜单是同步 remove()，退场动画没有可拦截的窗口。按 tab-anim 的做法劫持：
 * 只拦 .b3-menu，打标记、加退场类，动画放完再真正移除；其它元素原样放行。
 */
function patchRemove(disposables: DisposableStore): void {
  const original = Element.prototype.remove;
  Element.prototype.remove = function remove(this: Element) {
    if (this instanceof HTMLElement && this.classList.contains('b3-menu') && !this.hasAttribute(CLOSING)) {
      this.setAttribute(CLOSING, '');
      this.classList.remove(ENTERING_CLASS);
      this.classList.add(CLOSING_CLASS);
      window.setTimeout(() => original.call(this), EXIT_MS);
      return;
    }
    return original.call(this);
  };
  disposables.add(
    toDisposable(() => {
      Element.prototype.remove = original;
    })
  );
}

function scan(): void {
  for (const menu of document.querySelectorAll<HTMLElement>(MENU_SELECTOR)) {
    if (menu.hasAttribute(MARK)) continue;
    placeOrigin(menu);
  }
}

export const menuOriginFeature: ThemeFeature = {
  id: 'menu-origin',
  mount(context) {
    patchRemove(context.disposables);

    const remember = (event: Event) => {
      const pointer = event as PointerEvent;
      if (typeof pointer.clientX !== 'number') return;
      pointerX = pointer.clientX;
      pointerY = pointer.clientY;
      seenPointer = true;
    };
    context.disposables.add(addDisposableListener(document, 'pointermove', remember, true));
    context.disposables.add(addDisposableListener(document, 'pointerdown', remember, true));

    const schedule = () => {
      if (!seenPointer) return;
      for (const delay of SCAN_DELAYS) {
        window.setTimeout(scan, delay);
      }
    };
    context.disposables.add(addDisposableListener(document, 'pointerdown', schedule, true));
    context.disposables.add(addDisposableListener(document, 'keydown', schedule, true));

    /* 关闭还有一条路径是给菜单挂 fn__none 隐藏（不是 remove），这里补一段：
       看到 .b3-menu 被加上 fn__none，先摘掉、演完退场再加回去。 */
    const exitObserver = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type !== 'attributes') continue;
        const menu = record.target;
        if (!(menu instanceof HTMLElement)) continue;
        if (!menu.classList.contains('b3-menu') || !menu.classList.contains('fn__none')) continue;
        if (menu.hasAttribute(CLOSING)) continue;
        menu.setAttribute(CLOSING, '');
        menu.classList.remove('fn__none', ENTERING_CLASS);
        menu.classList.add(CLOSING_CLASS);
        window.setTimeout(() => {
          menu.classList.add('fn__none');
          menu.classList.remove(CLOSING_CLASS);
        }, EXIT_MS);
      }
    });
    exitObserver.observe(document.body, {
      attributes: true,
      attributeFilter: ['class'],
      subtree: true,
    });
    context.disposables.add({ dispose: () => exitObserver.disconnect() });

    /* 兜底：有些入口是程序化打开的（没有指针事件），菜单一插入就按最后已知的指针位置补。 */
    const observer = new MutationObserver(() => {
      if (seenPointer) scan();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    context.disposables.add({ dispose: () => observer.disconnect() });
  },
};
