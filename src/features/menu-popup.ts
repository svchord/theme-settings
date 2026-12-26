import { menuDuration, startFrom } from './motion';
import { CLONE_ATTR, ENTERING_CLASS, CLOSING_CLASS, placeMenuOrigin, playMenuExit } from './menu-motion';
import { toDisposable, type IDisposable } from '../lifecycle';
import { addDisposableListener } from '../dom';

/**
 * 通用插件浮层协议：节点标记 data-ts-popup="menu" 后使用宿主的菜单运动语言。
 *
 * 进场由 DOM 观察器接管：插件先把节点定位好再显示（或先 visibility:hidden 再在 rAF 里
 * 定位并显示），观察器在绘制前打上入场类。
 *
 * 退场必须由插件在销毁内容之前发 cancelable 的 ts-popup-close 事件：
 * React 的 root.unmount() 会先清空节点再 remove()，等到 DOM 被移除时快照已经没了。
 * 监听器复制快照并调用 detail.close；如果没有监听器（未装 theme-settings 或动效关闭），
 * dispatchEvent 返回 true，插件应自己执行 close。
 */
export const MENU_POPUP_SELECTOR = '[data-ts-popup="menu"]';
export const MENU_POPUP_CLOSE_EVENT = 'ts-popup-close';

interface MenuPopupCloseDetail {
  close?: () => void;
}

interface Entry {
  timer: number;
}

function isVisible(el: HTMLElement): boolean {
  return (
    el.isConnected &&
    el.matches(MENU_POPUP_SELECTOR) &&
    !el.hasAttribute(CLONE_ATTR) &&
    !el.classList.contains('fn__none') &&
    !el.hidden &&
    el.style.display !== 'none' &&
    el.style.visibility !== 'hidden'
  );
}

function forEachMatch(node: Node, visit: (el: HTMLElement) => void): void {
  if (!(node instanceof HTMLElement)) return;
  if (node.matches(MENU_POPUP_SELECTOR)) visit(node);
  if (!node.childElementCount) return;
  for (const child of node.querySelectorAll<HTMLElement>(MENU_POPUP_SELECTOR)) visit(child);
}

export function mountMenuPopups(): IDisposable {
  const entries = new Map<HTMLElement, Entry>();
  const origins = new WeakMap<HTMLElement, string>();
  const shown = new WeakSet<HTMLElement>();
  const leaving = new WeakSet<HTMLElement>();
  const exits = new Set<() => void>();

  const stopEntry = (el: HTMLElement) => {
    const entry = entries.get(el);
    if (entry) {
      window.clearTimeout(entry.timer);
      entries.delete(el);
    }
    if (!entry && !origins.has(el)) return;
    el.classList.remove(ENTERING_CLASS);
    startFrom(el);
    const origin = origins.get(el);
    origins.delete(el);
    if (origin) el.style.transformOrigin = origin;
    else el.style.removeProperty('transform-origin');
  };

  const reset = (el: HTMLElement) => {
    stopEntry(el);
    shown.delete(el);
    leaving.delete(el);
    el.classList.remove(ENTERING_CLASS, CLOSING_CLASS);
    startFrom(el);
  };

  const startEntry = (el: HTMLElement) => {
    if (entries.has(el) || shown.has(el)) return;
    const duration = menuDuration(el, 'enter');
    if (!duration) {
      shown.add(el);
      return;
    }
    const origin = el.style.transformOrigin;
    if (!placeMenuOrigin(el)) return;
    origins.set(el, origin);
    const finish = () => {
      const entry = entries.get(el);
      if (!entry) return;
      window.clearTimeout(entry.timer);
      entries.delete(el);
      el.classList.remove(ENTERING_CLASS);
      startFrom(el);
    };
    const timer = window.setTimeout(finish, duration + 32);
    entries.set(el, { timer });
    shown.add(el);
  };

  const hasTrackedState = (el: HTMLElement) =>
    entries.has(el) ||
    origins.has(el) ||
    shown.has(el) ||
    leaving.has(el) ||
    el.classList.contains(ENTERING_CLASS) ||
    el.classList.contains(CLOSING_CLASS);

  const sync = (el: HTMLElement) => {
    if (!el.matches(MENU_POPUP_SELECTOR) || el.hasAttribute(CLONE_ATTR)) return;
    /* 先处理隐藏：复用节点在 close 里置 visibility:hidden 时仍留在 DOM，必须走 reset
       清掉 leaving。但只在有残留状态时才 reset——reset 会写内联样式，无条件重写在
       MutationObserver 回调里会反复触发 style 记录形成微任务死循环。 */
    if (!isVisible(el)) {
      if (hasTrackedState(el)) reset(el);
      return;
    }
    if (leaving.has(el)) return;
    if (!entries.has(el) && !shown.has(el)) startEntry(el);
  };

  // class / style 在编辑器内变化频繁，只订阅声明过协议的浮层。
  const visibility = new MutationObserver((records) => {
    for (const { target } of records) if (target instanceof HTMLElement) sync(target);
  });
  const watch = (el: HTMLElement) => {
    if (el.hasAttribute(CLONE_ATTR)) return;
    if (!el.matches(MENU_POPUP_SELECTOR)) return reset(el);
    visibility.observe(el, { attributeFilter: ['class', 'style', 'hidden'] });
    sync(el);
  };
  const observer = new MutationObserver((mutations) => {
    for (const mutation of mutations) {
      if (mutation.type === 'attributes') {
        if (mutation.target instanceof HTMLElement) watch(mutation.target);
        continue;
      }
      for (const node of mutation.addedNodes) forEachMatch(node, watch);
      for (const node of mutation.removedNodes) forEachMatch(node, reset);
    }
  });
  observer.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-ts-popup'],
  });

  let disposed = false;
  const onClose = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const popup = target.closest<HTMLElement>(MENU_POPUP_SELECTOR);
    if (!popup || !isVisible(popup) || leaving.has(popup)) return;
    const close = (event as CustomEvent<MenuPopupCloseDetail>).detail?.close;
    if (typeof close !== 'function') return;

    let finish: (() => void) | undefined;
    const exit = playMenuExit(popup, {
      preserveInlineStyle: true,
      onFinish: () => {
        if (finish) exits.delete(finish);
        leaving.delete(popup);
        if (!disposed && popup.isConnected) sync(popup);
      },
    });
    if (!exit) return;
    finish = exit.finish;
    exits.add(finish);
    event.preventDefault();
    stopEntry(popup);
    shown.delete(popup);
    leaving.add(popup);
    close();
  };
  const closeListener = addDisposableListener(document, MENU_POPUP_CLOSE_EVENT, onClose, true);
  document.querySelectorAll<HTMLElement>(MENU_POPUP_SELECTOR).forEach(watch);

  return toDisposable(() => {
    disposed = true;
    observer.disconnect();
    visibility.disconnect();
    closeListener.dispose();
    for (const el of [...entries.keys()]) reset(el);
    for (const finish of [...exits]) finish();
    for (const el of document.querySelectorAll<HTMLElement>(MENU_POPUP_SELECTOR)) {
      if (!el.hasAttribute(CLONE_ATTR)) reset(el);
    }
  });
}
