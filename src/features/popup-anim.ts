import { insertStyle, toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';
import popupAnimCss from './popup-anim.scss?inline';

/**
 * 类菜单浮层动画（独立 feature，依赖菜单动画开关）。
 *
 * 这些浮层长得像菜单，但宿主没有走 menus.menu：显隐分别是切 fn__none、改内联
 * display、或者整块移除节点。没有可劫持的方法，只能在 DOM 层面观察后自己打类。
 *
 * 曲线不另起一套，直接复用 motion 的 mixin：同一个产品里菜单和类菜单浮层的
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

/**
 * 走宿主 Dialog 的两块浮层：日期选择器和文档图标（emoji）选择器。
 * 可动的表面是 .b3-dialog__container，外壳是宿主自己建的包装层：
 * emoji 带 data-key="dialog-emojis"，日期选择器带 .date-picker-dialog。
 *
 * 判定只用宿主自己的结构标记，不用主题侧的 data-theme-dialog-id：那是 dialog-id
 * 写的，而 dialog-id 由主题声明（style=m3 才挂载），popup-anim 是插件内置功能，
 * 换个主题不该跟着失效。
 */
const DIALOG_MARKS = '[data-key="dialog-emojis"], .date-picker-dialog';
const DIALOG_SURFACE = ':scope > .b3-dialog > .b3-dialog__container';

/** 宿主 Dialog 实例里这里用得到的部分。 */
interface DialogLike {
  element?: HTMLElement;
  destroying?: boolean;
}

/** 先看包装层标记再往下找，别的对话框（设置、历史…）一次 matches 就结束。 */
function dialogSurface(root: HTMLElement | undefined): HTMLElement | null {
  if (!root || !root.isConnected || !root.matches(DIALOG_MARKS)) return null;
  return root.querySelector<HTMLElement>(DIALOG_SURFACE);
}

/**
 * 进场：宿主没有构造钩子（打开全在构造函数里，不经过任何原型方法），但构造函数里
 * `window.siyuan.dialogs.push(this)` 早于 this.element 的创建。把实例数组换成代理，
 * push 那一刻就能拿到实例；构造是同步的，微任务里元素已经插入、宿主自己的定位也跑完，
 * 而微任务仍在首帧绘制之前——比观察 DOM 更准，也不用猜是哪个属性把浮层标出来的。
 */
function hookDialogs(onCreated: (dialog: DialogLike) => void): (() => void) | null {
  const host = (window as unknown as { siyuan?: { dialogs?: unknown[] } }).siyuan;
  const original = host?.dialogs;
  if (!host || !Array.isArray(original)) return null;
  const proxy = new Proxy(original, {
    get(target, key, receiver) {
      if (key !== 'push') return Reflect.get(target, key, receiver);
      return (...items: unknown[]) => {
        for (const item of items) onCreated(item as DialogLike);
        return target.push(...(items as never[]));
      };
    },
  });
  host.dialogs = proxy;
  return () => {
    host.dialogs = original;
  };
}

/**
 * 退场：和 tab-anim 一样从实例反查原型再打补丁。destroy() 里 --open 还没撤、
 * 容器还在静止态，正是要接管的时刻；宿主 190ms 后才 remove()，149ms 的退场赶得上。
 *
 * 演的是克隆而不是真节点：日期选择器的 closeGuard 在 destroy() 开头就把日历和输入框
 * 从 DOM 里摘了（field.destroy() 末尾 remove()），真节点上的动画第一帧就是空壳。
 * 快照必须在调用原方法之前取，而且得连包装层一起克隆，见 playDialogExit。
 *
 * 插件 API 的对话框是 Dialog 的子类（destroy 继承自基类），所以往上找到自己拥有
 * destroy 的那层再打，两种实例都能命中。
 */
type DestroyFn = ((...args: unknown[]) => unknown) & { __themePatched?: boolean };

let restoreDestroy: (() => void) | null = null;

function patchDialogDestroy(instance: DialogLike): void {
  if (restoreDestroy) return;
  let proto = Object.getPrototypeOf(instance) as { destroy?: DestroyFn } | null;
  while (proto && !Object.prototype.hasOwnProperty.call(proto, 'destroy')) proto = Object.getPrototypeOf(proto);
  const original = proto?.destroy;
  if (!proto || typeof original !== 'function' || original.__themePatched) return;
  const owner = proto;

  const patched: DestroyFn = function (this: DialogLike, ...args: unknown[]) {
    const root = this.destroying ? undefined : this.element;
    const surface = dialogSurface(root);
    const clone = root && surface ? playDialogExit(root, surface) : null;
    if (clone && surface) hideSurface(surface);
    const result = Reflect.apply(original, this, args);
    /* closeGuard 拦下来时 destroying 仍是 false：撤掉克隆，把真节点放回去。 */
    if (clone && surface && !this.destroying) {
      clone.remove();
      showSurface(surface);
    }
    return result;
  };
  patched.__themePatched = true;
  owner.destroy = patched;
  restoreDestroy = () => {
    owner.destroy = original;
  };
}

type State = 'hidden' | 'shown' | 'closing';

/** 指针落点，进场时用它算缩放中心（和 menu-anim 同一套规则）。 */
let pointerX = 0;
let pointerY = 0;
let pointerKnown = false;

/**
 * 进场时的静止几何。动画没演完时再量，rect 已经含了 scale，和布局尺寸对不上。
 * 所以按 offsetWidth/offsetHeight 判断有没有被缩放：没缩放就信实时值（浮层可能挪过位置），
 * 缩放就回落到进场时记下的那份。
 */
const restingRects = new WeakMap<HTMLElement, DOMRect>();

function rectOf(el: HTMLElement): DOMRect {
  const live = el.getBoundingClientRect();
  const scaled = Math.abs(live.width - el.offsetWidth) > 1 || Math.abs(live.height - el.offsetHeight) > 1;
  return scaled ? (restingRects.get(el) ?? live) : live;
}

/** 缩放中心是指针落点（相对元素左上角的像素），不是四选一的角。 */
function placeOrigin(el: HTMLElement): void {
  if (!pointerKnown) return;
  const rect = rectOf(el);
  if (rect.width < MIN_SIZE || rect.height < MIN_SIZE) return;
  const x = Math.min(Math.round(rect.width), Math.max(0, Math.round(pointerX - rect.left)));
  const y = Math.min(Math.round(rect.height), Math.max(0, Math.round(pointerY - rect.top)));
  el.style.transformOrigin = `${x}px ${y}px`;
}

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
  placeOrigin(el);
  restingRects.set(el, el.getBoundingClientRect());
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
      restingRects.set(el, el.getBoundingClientRect());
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

/** 克隆在演，真节点 190ms 后才被移除：先按掉，免得半透明时透出重影。 */
function hideSurface(el: HTMLElement): void {
  el.style.transition = 'none';
  el.style.opacity = '0';
  el.style.pointerEvents = 'none';
}

/** closeGuard 把关闭拦下来时还原上面那三条。 */
function showSurface(el: HTMLElement): void {
  el.style.removeProperty('transition');
  el.style.removeProperty('opacity');
  el.style.removeProperty('pointer-events');
}

function reset(el: HTMLElement): void {
  clearTimer(el);
  el.classList.remove(ENTERING_CLASS, CLOSING_CLASS);
  el.style.removeProperty('transform-origin');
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
function playCloneExit(menu: HTMLElement): void {
  if (menu.getClientRects().length === 0) return;
  const rect = rectOf(menu);
  const width = menu.offsetWidth;
  const height = menu.offsetHeight;
  if (width < MIN_SIZE || height < MIN_SIZE) return;

  const cs = getComputedStyle(menu);
  const { exit: exitMs } = durationsOf(menu);
  const clone = menu.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.setAttribute(CLONE_ATTR, '');
  clone.setAttribute('aria-hidden', 'true');
  /* 冻结几何，并显式写回「已打开」的 transform/opacity：
   * 宿主把它们写在祖先选择器上，克隆脱离了那层祖先就会退回 scale(0.8)/opacity:0，
   * 动画虽然能盖住，但动画起来之前那一帧会先闪出一个小一号的副本。 */
  clone.style.cssText = [
    'position: fixed',
    `left: ${rect.left}px`,
    `top: ${rect.top}px`,
    `width: ${width}px`,
    `height: ${height}px`,
    'margin: 0',
    'transform: none',
    'opacity: 1',
    `transform-origin: ${cs.transformOrigin}`,
    `z-index: ${cs.zIndex === 'auto' ? getComputedStyle(menu.parentElement ?? menu).zIndex : cs.zIndex}`,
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

/**
 * 对话框退场用整壳克隆。
 *
 * 只克隆 .b3-dialog__container 会把它从包装层的上下文里摘出来：按包装层写的规则全部
 * 失效——.date-picker-dialog .b3-dialog__body { overflow: hidden } 一丢，日历区在退场时
 * 当场冒出滚动条；主题按包装层类名写的圆角也一起退回普通弹窗的档位。
 * 连包装层一起克隆，布局和样式原样复现，只有动效类打在里面的容器上。
 */
function playDialogExit(root: HTMLElement, surface: HTMLElement): HTMLElement | null {
  const { exit: exitMs } = durationsOf(surface);
  const clone = root.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.setAttribute(CLONE_ATTR, '');
  clone.setAttribute('aria-hidden', 'true');
  clone.style.pointerEvents = 'none';
  /* 遮罩是全屏的，克隆里用不上，留着只会在退场时多盖一层。 */
  clone.querySelector('.b3-dialog__scrim')?.remove();
  const cloneSurface = clone.querySelector<HTMLElement>('.b3-dialog__container');
  if (!cloneSurface) return null;
  cloneSurface.classList.remove(ENTERING_CLASS);
  cloneSurface.classList.add(CLOSING_CLASS);
  cloneSurface.style.setProperty('--ts-popup-exit-duration', `${exitMs}ms`);

  document.body.append(clone);
  const done = (event?: AnimationEvent) => {
    if (event && event.target !== cloneSurface) return;
    cloneSurface.removeEventListener('animationend', done);
    clone.remove();
  };
  cloneSurface.addEventListener('animationend', done);
  window.setTimeout(done, exitMs + 120);
  return clone;
}

/** 本次变更里命中 selector 的元素，含变更节点自身（属性变化时只看该节点）。 */
function matchedIn(mutation: MutationRecord, selector: string): HTMLElement[] {
  const found: HTMLElement[] = [];
  const push = (node: Node | null) => {
    if (!(node instanceof HTMLElement)) return;
    if (node.matches(selector)) found.push(node);
    for (const child of node.querySelectorAll<HTMLElement>(selector)) found.push(child);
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

export const popupAnimFeature: ThemeFeature = {
  id: 'popup-anim',
  mount(context) {
    context.disposables.add(insertStyle('theme-settings-popup-anim', popupAnimCss));

    /* 捕获阶段记指针：宿主的菜单/弹窗处理器会 stopPropagation，
     * 冒泡阶段收不到。和 menu-anim 用同一份落点规则，两套动画起点才一致。 */
    const trackPointer = (event: Event): void => {
      const pointer = event as PointerEvent;
      if (typeof pointer.clientX !== 'number') return;
      pointerX = pointer.clientX;
      pointerY = pointer.clientY;
      pointerKnown = true;
    };
    document.addEventListener('pointermove', trackPointer, true);
    document.addEventListener('pointerdown', trackPointer, true);

    /* 对话框的进出场不走观察器：进场在构造那一刻拿实例，退场在 destroy 里接管。
     * 观察器只负责宿主自己隐藏/显示的那批浮层和 .av__panel。 */
    let disposed = false;
    const restoreDialogs = hookDialogs((dialog) => {
      patchDialogDestroy(dialog);
      /* 构造是同步的，微任务里元素已经插入、宿主自己的定位也跑完了。 */
      queueMicrotask(() => {
        if (disposed) return;
        const surface = dialogSurface(dialog.element);
        if (surface) enter(surface);
      });
    });

    const observer = new MutationObserver((mutations) => {
      const pending = new Set<HTMLElement>();
      const panels = new Set<HTMLElement>();
      for (const mutation of mutations) {
        for (const el of matchedIn(mutation, TARGETS)) pending.add(el);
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

    /* 只剩 .av__panel：宿主是 insertAdjacentHTML 手拼的，没有 Menu 实例也没有
     * 可劫持的方法；对话框有 destroy 可挂，不再需要动全局原型。 */
    const originalRemove = Element.prototype.remove;
    Element.prototype.remove = function (this: Element) {
      if (this instanceof HTMLElement && this.classList.contains('av__panel')) {
        const menu = this.querySelector<HTMLElement>(PANEL_MENU);
        if (menu) playCloneExit(menu);
      }
      return originalRemove.call(this);
    };

    context.disposables.add(
      toDisposable(() => {
        disposed = true;
        observer.disconnect();
        document.removeEventListener('pointermove', trackPointer, true);
        document.removeEventListener('pointerdown', trackPointer, true);
        Element.prototype.remove = originalRemove;
        restoreDialogs?.();
        restoreDestroy?.();
        restoreDestroy = null;
        document.querySelectorAll<HTMLElement>(TARGETS).forEach((el) => reset(el));
        document.querySelectorAll<HTMLElement>(`.${ENTERING_CLASS}, .${CLOSING_CLASS}`).forEach((el) => reset(el));
        document.querySelectorAll<HTMLElement>(`[${CLONE_ATTR}]`).forEach((clone) => clone.remove());
      })
    );
  },
};
