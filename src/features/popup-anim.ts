import { menuDuration, motionFrame, onFadeOut, startFrom } from './motion';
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
    if (host.dialogs === proxy) host.dialogs = original;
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
      finishers.get(clone)?.();
      showSurface(surface);
    }
    return result;
  };
  patched.__themePatched = true;
  owner.destroy = patched;
  restoreDestroy = () => {
    if (owner.destroy === patched) owner.destroy = original;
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
const finishers = new Map<HTMLElement, () => void>();
const origins = new WeakMap<HTMLElement, string>();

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

function enter(el: HTMLElement): void {
  const frame = el.classList.contains(CLOSING_CLASS) ? motionFrame(el) : undefined;
  finishers.get(el)?.();
  const duration = menuDuration(el, 'enter', true);
  if (!duration) return;
  if (!origins.has(el)) origins.set(el, el.style.transformOrigin);
  if (!frame) placeOrigin(el);
  startFrom(el, frame);
  restingRects.set(el, el.getBoundingClientRect());
  el.style.setProperty('--ts-popup-enter-time', `${duration}ms`);
  el.classList.add(ENTERING_CLASS);
  const finish = () => {
    window.clearTimeout(timer);
    el.classList.remove(ENTERING_CLASS);
    startFrom(el);
    el.style.removeProperty('--ts-popup-enter-time');
    finishers.delete(el);
  };
  const timer = window.setTimeout(finish, duration + 32);
  finishers.set(el, finish);
}

function exit(el: HTMLElement): void {
  const frame = motionFrame(el);
  finishers.get(el)?.();
  const duration = menuDuration(el, 'exit', true);
  if (!duration) {
    states.set(el, 'hidden');
    return;
  }
  startFrom(el, frame);
  el.style.setProperty('--ts-popup-exit-time', `${duration}ms`);
  el.classList.add(CLOSING_CLASS);
  finishers.set(
    el,
    onFadeOut(el, duration, () => {
      finishers.delete(el);
      el.classList.remove(CLOSING_CLASS);
      startFrom(el);
      el.style.removeProperty('--ts-popup-exit-time');
      states.set(el, 'hidden');
    })
  );
}

function appendClone(clone: HTMLElement, surface: HTMLElement, duration: number): void {
  surface.classList.remove(ENTERING_CLASS);
  surface.classList.add(CLOSING_CLASS);
  surface.style.setProperty('--ts-popup-exit-time', `${duration}ms`);
  document.body.append(clone);
  finishers.set(
    clone,
    onFadeOut(surface, duration, () => {
      finishers.delete(clone);
      clone.remove();
    })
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
  finishers.get(el)?.();
  const origin = origins.get(el);
  if (origin !== undefined) el.style.transformOrigin = origin;
  origins.delete(el);
  restingRects.delete(el);
  states.delete(el);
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

  if (shown && state !== 'shown') {
    // 快速重开会先终止退场，必须在旧的清理回调之后再写新状态。
    enter(el);
    states.set(el, 'shown');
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
  const exitMs = menuDuration(menu, 'exit', true);
  if (!exitMs) return;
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
  ].join('; ');
  startFrom(clone, motionFrame(menu));
  appendClone(clone, clone, exitMs);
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
  const exitMs = menuDuration(surface, 'exit', true);
  if (!exitMs) return null;
  const clone = root.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.setAttribute(CLONE_ATTR, '');
  clone.setAttribute('aria-hidden', 'true');
  clone.style.pointerEvents = 'none';
  /* 遮罩是全屏的，克隆里用不上，留着只会在退场时多盖一层。 */
  clone.querySelector('.b3-dialog__scrim')?.remove();
  const cloneSurface = clone.querySelector<HTMLElement>('.b3-dialog__container');
  if (!cloneSurface) return null;
  startFrom(cloneSurface, motionFrame(surface));
  appendClone(clone, cloneSurface, exitMs);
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
  if (mutation.type === 'attributes') {
    if (mutation.target instanceof HTMLElement && mutation.target.matches(selector)) found.push(mutation.target);
  } else for (const node of mutation.addedNodes) push(node);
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

    // 只拦截具体面板的 remove，避免改写整页所有元素的原型。
    const panelsInUse = new Map<HTMLElement, () => void>();
    const trackPanel = (panel: HTMLElement) => {
      if (panelsInUse.has(panel) || !panel.isConnected) return;
      const menu = panel.querySelector<HTMLElement>(PANEL_MENU);
      if (!menu) return;
      const original = panel.remove;
      const descriptor = Object.getOwnPropertyDescriptor(panel, 'remove');
      const remove = () => {
        playCloneExit(menu);
        panelsInUse.get(panel)?.();
        original.call(panel);
      };
      panel.remove = remove;
      panelsInUse.set(panel, () => {
        panelsInUse.delete(panel);
        reset(menu);
        if (panel.remove !== remove) return;
        if (descriptor) Object.defineProperty(panel, 'remove', descriptor);
        else Reflect.deleteProperty(panel, 'remove');
      });
      enter(menu);
    };
    const observer = new MutationObserver((mutations) => {
      const pending = new Set<HTMLElement>();
      for (const mutation of mutations) {
        for (const el of matchedIn(mutation, TARGETS)) pending.add(el);
        if (mutation.type === 'childList') {
          for (const panel of matchedIn(mutation, PANEL)) trackPanel(panel);
          if (mutation.target instanceof HTMLElement && mutation.target.matches(PANEL)) trackPanel(mutation.target);
        }
      }
      for (const [panel, release] of panelsInUse) if (!panel.isConnected) release();
      for (const el of pending) sync(el);
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'style'],
    });

    context.disposables.add(
      toDisposable(() => {
        disposed = true;
        observer.disconnect();
        document.removeEventListener('pointermove', trackPointer, true);
        document.removeEventListener('pointerdown', trackPointer, true);
        pointerKnown = false;
        for (const release of panelsInUse.values()) release();
        for (const finish of finishers.values()) finish();
        restoreDialogs?.();
        restoreDestroy?.();
        restoreDestroy = null;
        document.querySelectorAll<HTMLElement>(TARGETS).forEach((el) => reset(el));
      })
    );
  },
};
