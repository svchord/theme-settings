import { addDisposableListener } from '../dom';
import { toDisposable, type IDisposable } from '../lifecycle';
import { menuDuration, motionFrame, onFadeOut, startFrom } from './motion';

/**
 * 菜单与菜单式浮层共用的运动原语。
 * 宿主菜单只提供 .b3-menu 节点，插件浮层只认通用协议；两者必须共用同一套起点、
 * 退场快照和关键帧，否则同一个产品里会出现两种「菜单动画」。
 */
export const ENTERING_CLASS = 'theme-menu--entering';
export const CLOSING_CLASS = 'theme-menu--closing';
export const MEASURING_ATTR = 'data-theme-menu-measuring';
export const CLONE_ATTR = 'data-theme-menu-clone';
export const MIN_SIZE = 8;

let pointerX = 0;
let pointerY = 0;
let pointerKnown = false;

let pointerUsers = 0;
let pointerListeners: IDisposable[] = [];

// 捕获阶段记指针，菜单与浮层同时启用时共用监听。
export function trackMenuPointer(): IDisposable {
  if (pointerUsers++ === 0) {
    const listener = (event: Event) => {
      const pointer = event as PointerEvent;
      if (typeof pointer.clientX !== 'number') return;
      pointerX = pointer.clientX;
      pointerY = pointer.clientY;
      pointerKnown = true;
    };
    pointerListeners = ['pointermove', 'pointerdown'].map((type) =>
      addDisposableListener(document, type, listener, { capture: true })
    );
  }
  return toDisposable(() => {
    if (--pointerUsers) return;
    for (const listener of pointerListeners) listener.dispose();
    pointerListeners = [];
    pointerKnown = false;
  });
}

/** 指针相对目标盒的落点；尚未发生指针事件或盒子太小时返回 null。 */
export function pointerOriginFor(rect: DOMRect): string | null {
  if (!pointerKnown || rect.width < MIN_SIZE || rect.height < MIN_SIZE) return null;
  const x = Math.min(Math.round(rect.width), Math.max(0, Math.round(pointerX - rect.left)));
  const y = Math.min(Math.round(rect.height), Math.max(0, Math.round(pointerY - rect.top)));
  return `${x}px ${y}px`;
}

/**
 * 缩放中心就是指针落点（相对菜单左上角的像素），不是四选一的角。
 * 从退场克隆接续时沿用克隆的 origin，反向动画才不会跳一下。
 */
export function placeMenuOrigin(menu: HTMLElement, closing?: HTMLElement): boolean {
  const rect = menu.getBoundingClientRect();
  if (rect.width < MIN_SIZE || rect.height < MIN_SIZE) return false;
  menu.style.transformOrigin = pointerOriginFor(rect) ?? '0px 0px';
  if (
    closing?.isConnected &&
    Math.abs(parseFloat(closing.style.left) - rect.left) < 1 &&
    Math.abs(parseFloat(closing.style.top) - rect.top) < 1
  ) {
    const frame = motionFrame(closing);
    startFrom(menu, frame);
    menu.style.transformOrigin = frame.transformOrigin;
  }
  menu.classList.add(ENTERING_CLASS);
  return true;
}

export interface MenuExitOptions {
  /** 插件浮层保留根节点上的内联自定义属性，不能被宿主菜单的几何重置清掉。 */
  preserveInlineStyle?: boolean;
  /** 克隆在动画结束后移除时通知调用方，便于释放自己的清理集合。 */
  onFinish?: () => void;
}

/** 两个节点结构相同，退出快照需要保持当前滚动位置，否则长面板会跳回顶部。 */
function copyScroll(source: HTMLElement, clone: HTMLElement): void {
  const sourceElements = [source, ...source.querySelectorAll<HTMLElement>('*')];
  const cloneElements = [clone, ...clone.querySelectorAll<HTMLElement>('*')];
  if (sourceElements.length !== cloneElements.length) return;
  for (let i = 0; i < sourceElements.length; i += 1) {
    const from = sourceElements[i]!;
    const to = cloneElements[i]!;
    if (from.scrollTop) to.scrollTop = from.scrollTop;
    if (from.scrollLeft) to.scrollLeft = from.scrollLeft;
  }
}

export interface MenuExit {
  clone: HTMLElement;
  finish: () => void;
}

/**
 * 插件浮层常挂在带高层级的 portal/positioner 里：Popup 自身可能只有 z-50，
 * 真正相对 body 的层级在祖先层叠上下文上。退场克隆挂到 body 后要取这条链上
 * 最大的 z-index，否则会被原有的宿主面板/父浮层盖住，看起来像没有退场动画。
 */
function maxStackZIndex(menu: HTMLElement): string | undefined {
  let max: number | undefined;
  for (let node: HTMLElement | null = menu; node && node !== document.body; node = node.parentElement) {
    const raw = getComputedStyle(node).zIndex;
    if (!raw || raw === 'auto') continue;
    const value = Number.parseInt(raw, 10);
    if (!Number.isFinite(value)) continue;
    if (max === undefined || value > max) max = value;
  }
  return max === undefined ? undefined : String(max);
}

/**
 * 宿主菜单 remove 会同步清空内容；插件节点也常在 React unmount 后直接消失。
 * 两者都只能在消失前取快照，把退场演在克隆上。
 */
export function playMenuExit(menu: HTMLElement, options: MenuExitOptions = {}): MenuExit | undefined {
  const exitMs = menuDuration(menu, 'exit');
  if (!exitMs || !menu.isConnected || menu.matches('.b3-menu--fullscreen,.b3-menu--sheet,.fn__none')) return;
  const frame = motionFrame(menu);
  /* 只在撤掉入场后量布局盒，否则复制出来的宽高还会被缩放一次。 */
  menu.classList.remove(ENTERING_CLASS);
  const rect = menu.getBoundingClientRect();
  if (rect.width < MIN_SIZE || rect.height < MIN_SIZE) return;

  const clone = menu.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.classList.remove(ENTERING_CLASS, CLOSING_CLASS, 'fn__none');
  clone.removeAttribute(MEASURING_ATTR);
  /* 子菜单可能正处在自己的退场里；克隆里再演一次会在根菜单退场上叠一层动效。 */
  for (const submenu of clone.querySelectorAll<HTMLElement>('.theme-submenu--closing, .theme-submenu--entering')) {
    submenu.classList.remove('theme-submenu--closing', 'theme-submenu--entering');
    startFrom(submenu);
    submenu.style.removeProperty('--ts-menu-exit-duration');
  }
  clone.classList.add(CLOSING_CLASS);
  clone.setAttribute(CLONE_ATTR, '');
  clone.setAttribute('aria-hidden', 'true');

  const computedZIndex = getComputedStyle(menu).zIndex;
  const zIndex = options.preserveInlineStyle
    ? (maxStackZIndex(menu) ?? (computedZIndex !== 'auto' ? computedZIndex : menu.style.zIndex || '1'))
    : menu.style.zIndex || '1';
  if (!options.preserveInlineStyle) clone.removeAttribute('style');
  clone.style.position = 'fixed';
  clone.style.left = `${rect.left}px`;
  clone.style.top = `${rect.top}px`;
  clone.style.right = 'auto';
  clone.style.bottom = 'auto';
  clone.style.width = `${rect.width}px`;
  clone.style.height = `${rect.height}px`;
  clone.style.zIndex = zIndex;
  clone.style.margin = '0';
  clone.style.pointerEvents = 'none';
  clone.style.transformOrigin = frame.transformOrigin;
  clone.style.setProperty('--ts-menu-exit-duration', `${exitMs}ms`);

  startFrom(clone, frame);
  document.body.append(clone);
  if (options.preserveInlineStyle) copyScroll(menu, clone);
  const finish = onFadeOut(clone, exitMs, () => {
    clone.remove();
    options.onFinish?.();
  });
  return { clone, finish };
}
