import { addDisposableListener } from '../dom';
import type { ThemeFeature } from './types';

/**
 * 菜单缩放的起点贴着触发它的指针。
 *
 * 主题侧给 .b3-menu 写的是 top left 兜底；菜单从指针上方弹出时，从左上角长出来很怪。
 * 用 pointerdown + 下一帧扫描，而不是 MutationObserver：宿主的菜单是 append 之后才写
 * left/top，观察器在插入那一帧读到的 rect 还是 (0,0)，算不出象限。
 */
const MENU_SELECTOR = '.b3-menu';
const MARK = 'data-theme-menu-origin';
const MIN_SIZE = 8;

let pointerX = 0;
let pointerY = 0;
let seenPointer = false;

function placeOrigin(menu: HTMLElement): void {
  const rect = menu.getBoundingClientRect();
  if (rect.width < MIN_SIZE || rect.height < MIN_SIZE) return;
  const vertical = pointerY < rect.top + rect.height / 2 ? 'top' : 'bottom';
  const horizontal = pointerX < rect.left + rect.width / 2 ? 'left' : 'right';
  menu.style.transformOrigin = vertical + ' ' + horizontal;
  menu.setAttribute(MARK, '');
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
    const remember = (event: Event) => {
      const pointer = event as PointerEvent;
      pointerX = pointer.clientX;
      pointerY = pointer.clientY;
      seenPointer = true;
    };
    context.disposables.add(addDisposableListener(document, 'pointerdown', remember, true));

    /* 菜单在 pointerdown 之后才建，下一帧扫一次即可；再补一帧给宿主写 left/top。 */
    const schedule = () => {
      if (!seenPointer) return;
      requestAnimationFrame(() => {
        scan();
        requestAnimationFrame(scan);
      });
    };
    context.disposables.add(addDisposableListener(document, 'pointerdown', schedule, true));
    context.disposables.add(addDisposableListener(document, 'keydown', schedule, true));
  },
};
