import { insertStyle, toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';
import popupMotionCss from './popup-motion.scss?inline';

/**
 * 类菜单浮层动画（独立 feature，依赖菜单动画开关）。
 *
 * 这些浮层长得像菜单，但宿主没有走 menus.menu：显隐分别是切 fn__none、改内联
 * display、或者整块移除节点。没有可劫持的方法，只能在 DOM 层面观察后自己打类。
 *
 * 曲线不另起一套，直接复用 menu-motion 的 mixin：同一个产品里菜单和类菜单浮层的
 * 运动语言必须一致，各写一套只会看起来像两个应用拼起来的。
 *
 * 分两条路：
 * - 元素还在、只是被隐藏的（hint / util / 数据库下拉）→ 直接在原元素上演出退场。
 *   克隆会丢主题上下文（.b3-menu 的 padding/gap 是后代选择器），子菜单底部空白就是这么来的。
 * - 整块 remove() 的（.av__panel）→ 只能克隆。宿主是 insertAdjacentHTML 手拼的
 *   HTML，不是 Menu 实例，拿不到任何可劫持的生命周期。
 */
const FALLBACK_ENTER = 420;
const FALLBACK_EXIT = 149;

const ENTERING_CLASS = 'theme-popup--entering';
const CLOSING_CLASS = 'theme-popup--closing';
const CLONE_ATTR = 'data-theme-popup-clone';
const MIN_SIZE = 8;

/** 宿主自己隐藏、元素还在的浮层。 */
const TARGETS = '.protyle-hint, .protyle-util, .av__select-dropdown, .av__calendar-undated-panel';
/** 整块 remove() 的浮层，动效作用在它直接子级的 .b3-menu 上。 */
const PANEL = '.av__panel';
const PANEL_MENU = ':scope > .b3-menu';

type State = 'hidden' | 'shown' | 'closing';

const states = new WeakMap<HTMLElement, State>();
const timers = new WeakMap<HTMLElement, number>();
const panelEntered = new WeakSet<HTMLElement>();

function parseDuration(raw: string, fallback: number): number {
  const value = raw.trim();
  if (!value) return fallback;
  const num = Number.parseFloat(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return value.endsWith('ms') ? num : num * 1000;
}

/** 时长按浮层自己声明优先，其次沿用菜单变量，最后才是兜底值。 */
function durationsOf(el: HTMLElement): { enter: number; exit: number } {
  const cs = getComputedStyle(el);
  const read = (popup: string, menu: string, fallback: number) =>
    parseDuration(cs.getPropertyValue(popup) || cs.getPropertyValue(menu), fallback);
  return {
    enter: read('--ts-popup-enter-duration', '--ts-menu-enter-duration', FALLBACK_ENTER),
    exit: read('--ts-popup-exit-duration', '--ts-menu-exit-duration', FALLBACK_EXIT),
  };
}

/**
 * 只看宿主自己留下的隐藏标记，不看 getClientRects：退场时是我们用 CSS 把盒子撑开的，
 * 拿渲染结果判断会把「正在退场」误判成「又被打开」，当场反转回进场。
 */
function hostHidden(el: HTMLElement): boolean {
  if (!el.isConnected) return true;
  if (el.classList.contains('fn__none')) return true;
  return el.style.display === 'none';
}

/** 源码编辑面板是浮动窗口（480+ 宽、带标题栏和拖拽手柄），不是菜单，不参与这套动画。 */
function isMenuLike(el: HTMLElement): boolean {
  if (el.classList.contains('protyle-util--mobile')) return false;
  return !el.querySelector(':scope > .protyle-util__scroll, :scope > .fn__flex-column > .protyle-util__scroll');
}

function clearTimer(el: HTMLElement): void {
  const id = timers.get(el);
  if (id !== undefined) {
    window.clearTimeout(id);
    timers.delete(el);
  }
}

function enter(el: HTMLElement): void {
  clearTimer(el);
  el.classList.remove(CLOSING_CLASS);
  /* 强制回流，连续快速开合时同一套 keyframes 才能重新触发。 */
  void el.offsetWidth;
  const { enter: enterMs } = durationsOf(el);
  el.style.setProperty('--ts-popup-enter-duration', `${enterMs}ms`);
  el.classList.add(ENTERING_CLASS);
  timers.set(
    el,
    window.setTimeout(() => {
      el.classList.remove(ENTERING_CLASS);
      el.style.removeProperty('--ts-popup-enter-duration');
      timers.delete(el);
    }, enterMs + 32)
  );
}

function exit(el: HTMLElement): void {
  clearTimer(el);
  const { exit: exitMs } = durationsOf(el);
  el.classList.remove(ENTERING_CLASS);
  void el.offsetWidth;
  el.style.setProperty('--ts-popup-exit-duration', `${exitMs}ms`);
  el.classList.add(CLOSING_CLASS);

  const done = (event?: AnimationEvent) => {
    if (event && event.target !== el) return;
    el.removeEventListener('animationend', done);
    clearTimer(el);
    el.classList.remove(CLOSING_CLASS);
    el.style.removeProperty('--ts-popup-exit-duration');
    states.set(el, 'hidden');
  };
  el.addEventListener('animationend', done);
  timers.set(
    el,
    window.setTimeout(() => done(), exitMs + 120)
  );
}

function reset(el: HTMLElement): void {
  clearTimer(el);
  el.classList.remove(ENTERING_CLASS, CLOSING_CLASS);
  el.style.removeProperty('--ts-popup-enter-duration');
  el.style.removeProperty('--ts-popup-exit-duration');
  states.set(el, 'hidden');
}

function sync(el: HTMLElement): void {
  if (!(el instanceof HTMLElement) || !el.matches(TARGETS)) return;
  /* 整块被 remove() 的浮层（.av__panel）已经脱离文档，再怎么打类也看不见，直接清干净。 */
  if (!isMenuLike(el) || !el.isConnected) {
    reset(el);
    return;
  }
  const state = states.get(el) ?? 'hidden';
  const shown = !hostHidden(el);

  if (state === 'closing') {
    if (shown) {
      /* 退场没演完又被打开：立刻切回进场，否则会停在 closing 的 display 覆盖里。 */
      states.set(el, 'shown');
      enter(el);
    }
    return;
  }
  if (shown && state !== 'shown') {
    states.set(el, 'shown');
    enter(el);
  } else if (!shown && state === 'shown') {
    states.set(el, 'closing');
    exit(el);
  }
}

/**
 * .av__panel 是宿主用 insertAdjacentHTML 手拼的，没有 Menu 实例，只能拦 remove()。
 *
 * 不能延后删除：openMenuPanel 用 document.querySelector(".av__panel") 判断开合，
 * 节点留着会让「关掉再点开」被当成又一次关闭。所以真节点立刻移除，动效在克隆上演。
 *
 * 克隆只取 .b3-menu 本身，不带 .av__panel 外壳：外壳会带着同一个类名留在文档里，
 * 宿主的 querySelector(".av__panel") 会命中克隆，退场这 149ms 内的重开点击照样被吞。
 * 丢掉外壳不影响观感——.av__panel 的后代规则全是尺寸约束，而尺寸这里已经冻结成内联值。
 */
function playPanelExit(menu: HTMLElement): void {
  if (menu.getClientRects().length === 0) return;
  const rect = menu.getBoundingClientRect();
  const width = menu.offsetWidth;
  const height = menu.offsetHeight;
  if (width < MIN_SIZE || height < MIN_SIZE) return;

  const { exit: exitMs } = durationsOf(menu);
  const clone = menu.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.setAttribute(CLONE_ATTR, '');
  clone.setAttribute('aria-hidden', 'true');
  /* 冻结几何：rect 含 transform，进场动画没演完时量到的是缩放后的尺寸，
   * 宽高必须取 offsetWidth/offsetHeight；位置可以用 rect——transform-origin 在左上角。 */
  clone.style.cssText = [
    'position: fixed',
    `left: ${rect.left}px`,
    `top: ${rect.top}px`,
    `width: ${width}px`,
    `height: ${height}px`,
    'margin: 0',
    `z-index: ${getComputedStyle(menu).zIndex}`,
    `--ts-popup-exit-duration: ${exitMs}ms`,
  ].join('; ');
  clone.classList.remove(ENTERING_CLASS);
  clone.classList.add(CLOSING_CLASS);

  document.body.append(clone);
  const done = (event?: AnimationEvent) => {
    if (event && event.target !== clone) return;
    clone.removeEventListener('animationend', done);
    clone.remove();
  };
  clone.addEventListener('animationend', done);
  window.setTimeout(done, exitMs + 120);
}

function candidatesOf(mutation: MutationRecord): HTMLElement[] {
  const found: HTMLElement[] = [];
  const push = (node: Node | null) => {
    if (!(node instanceof HTMLElement)) return;
    if (node.matches(TARGETS)) found.push(node);
    for (const child of node.querySelectorAll<HTMLElement>(TARGETS)) found.push(child);
  };
  if (mutation.type === 'attributes') push(mutation.target as Node);
  else for (const node of mutation.addedNodes) push(node);
  return found;
}

function panelsOf(mutation: MutationRecord): HTMLElement[] {
  const found: HTMLElement[] = [];
  if (mutation.type !== 'childList') return found;
  const push = (node: Node | null) => {
    if (!(node instanceof HTMLElement)) return;
    if (node.matches(PANEL)) found.push(node);
    for (const panel of node.querySelectorAll<HTMLElement>(PANEL)) found.push(panel);
  };
  for (const node of mutation.addedNodes) push(node);
  return found;
}

export const popupMotionFeature: ThemeFeature = {
  id: 'popup-motion',
  mount(context) {
    context.disposables.add(insertStyle('theme-settings-popup-motion', popupMotionCss));

    const observer = new MutationObserver((mutations) => {
      const pending = new Set<HTMLElement>();
      const panels = new Set<HTMLElement>();
      for (const mutation of mutations) {
        for (const el of candidatesOf(mutation)) pending.add(el);
        for (const el of panelsOf(mutation)) panels.add(el);
      }
      for (const panel of panels) {
        const menu = panel.querySelector<HTMLElement>(PANEL_MENU);
        /* 观察回调在定位代码之后才跑，这时 setPosition 已经量完，再缩放不会摆偏。 */
        if (menu && !panelEntered.has(menu)) {
          panelEntered.add(menu);
          enter(menu);
        }
      }
      for (const el of pending) sync(el);
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'style'],
    });

    const originalRemove = Element.prototype.remove;
    Element.prototype.remove = function (this: Element) {
      if (this instanceof HTMLElement && this.classList.contains('av__panel')) {
        const menu = this.querySelector<HTMLElement>(PANEL_MENU);
        if (menu) playPanelExit(menu);
      }
      return originalRemove.call(this);
    };

    context.disposables.add(
      toDisposable(() => {
        observer.disconnect();
        Element.prototype.remove = originalRemove;
        document.querySelectorAll<HTMLElement>(TARGETS).forEach(reset);
        document.querySelectorAll<HTMLElement>(`[${CLONE_ATTR}]`).forEach((clone) => clone.remove());
      })
    );
  },
};
