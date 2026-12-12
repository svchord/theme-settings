import { addDisposableListener } from '../../dom';
import { insertStyle, toDisposable } from '../../lifecycle';
import type { ThemeFeature } from '../types';

/**
 * 页签开合动画（劫持宿主的 addTab 与 remove 流程）。
 *
 * 和 tab-bar 是两件事：tab-bar 只管几何和配色，这里只管动画。分开挂载的好处是
 * 能只要 Chrome 几何、把开合交还给宿主（关掉开关时观察器、addTab 补丁和
 * transition-property: none 那张表一起回收，宿主的 max-width 过渡重新生效）。
 * 挂载条件同时要求 tabStyle=chrome 与 tabAnim 打开，见 baseConfig。
 *
 * 动画的时长、曲线由插件常量持有，不读主题侧变量：展开要陪思源创建编辑器的
 * 那波重活跑，收起要赶在 remove() 的 200ms 定时器之前收完，两者约束不同。
 */

const STYLE_ID = 'theme-tab-anim';
/**
 * 关掉宿主自己的 max-width 过渡，让 WAAPI 独占 width。
 *
 * 这张表跟着 feature 挂载/卸载：开关关掉时它一起被回收，宿主那条
 * transition: all 0.2s 就恢复生效——「关」等于回到原生过渡，不是瞬断。
 *
 * 关掉是必须的：宿主的过渡会和自己写内联 width 的 WAAPI 抢同一个属性，
 * 表现为动画跑到一半被 CSS 拉回去。宿主过渡只认 max-width（思源关闭页签
 * 时写的就是它），而等宽几何下 max-width 恒为 200，收窄的前半程没有位移，
 * 正是要绕开的那段空转。
 */
const STYLE_CSS = '#layouts .layout__center .layout-tab-bar:not(.protyle *) .item{transition-property:none}';

/** 只接管中心内容区的文档页签栏；编辑区内部的数据库视图切换条不归这套动画管。 */
const DEFAULT_BAR_SELECTOR = '#layouts .layout__center .layout-tab-bar:not(.protyle *)';
const READONLY_BAR = 'layout-tab-bar--readonly';
const ITEM = 'item';
const READONLY_ITEM = 'item--readonly';
/** 标记正在收起的页签：展开动画遇到它要让位，收起自身也靠它避免重复接管。 */
const CLOSING_MARK = 'data-theme-tab-closing';
/** 思源关闭页签写的就是这个内联值；见 common.js 的 removeTabAction。 */
const CLOSING_MAX_WIDTH = '0px';
/**
 * 展开和收起的时长、曲线由插件持有，不再读主题的 transition-duration。
 *
 * 两者的约束本来就不同：展开要陪思源创建编辑器的那波重活跑，收起要赶在
 * remove() 之前收完。共用一个 CSS 值意味着改一边必然牵动另一边。
 */
const OPEN_DURATION = 200;
/**
 * 展开/收起缓动 = Chromium 的 EASE_OUT，和 Chrome 页签一致。
 *
 * 出处：ui/views/animation/bounds_animator.h 的 tween_type_ 默认就是 EASE_OUT；
 * tab_container.cc 的 AnimateViewTo 用 RichAnimationDuration(200ms) 做时长。
 * 注意 tween.cc 的 EASE_OUT 不是贝塞尔而是二次函数 1-(1-x)²。
 *
 * cubic-bezier(1/3, 2/3, 2/3, 1) 是它的精确等价形式：
 *   x(t) = t，y(t) = 2t(1-t)² + 3t²(1-t) + t³ = 2t-t² = 2x-x² = 1-(1-x)²
 * 实测和 1-(1-x)² 的最大偏差 0.03%，纯浮点误差。
 * （tab.cc 里那个 FAST_OUT_SLOW_IN 是页签标题的bounds 动画，不是页签槽位动画。）
 */
const OPEN_EASING = 'cubic-bezier(0.333, 0.667, 0.667, 1)';
const CLOSE_DURATION = 200;
const CLOSE_EASING = 'cubic-bezier(0.333, 0.667, 0.667, 1)';
/** 思源 remove() 的定时器就是 200ms，收起动画必须在这之前收完。 */
const CLOSE_BUDGET = 200;
/**
 * 页签左右两侧内容的渐显窗口（按动画进度）。
 *
 * 展开时页签的左边缘不动、只向右长（实测 L 全程不变，R 从 0 长到满宽），
 * 所以两侧的时机不该一样：
 *   左侧的东西（左肩、图标）固定在最终位置，页签有一点宽度就该出现 → 早窗口；
 *   右侧的东西（右肩、关闭按钮）跟着移动的右边缘跑，要等边缘快到位 → 晚窗口。
 * 按宽度算会把淡入压成一小段（缓动前段很快），所以用进度。
 */
const LEFT_FADE_FROM = 0;
const LEFT_FADE_TO = 0.1;
const RIGHT_FADE_FROM = 0.6;
const RIGHT_FADE_TO = 0.95;

/**
 * 把页签的编辑器创建推迟到展开动画之后多久。
 *
 * 实测（240Hz）：不推迟时展开动画的帧间隔标准差 1.7ms、单帧最大位移 7.6px；
 * 推迟 250ms 后降到 0.6ms 和 4.4px，动画期零冻结。200ms 不够（动画本身要
 * 200ms 以上），250ms 正好让 Protyle 构造落在动画之后。
 */
/**
 * 兜底延迟：展开动画没跑起来（不在监听的页签栏、被中断）时也要把模型建出来，
 * 否则页签会永远空着。正常路径不等它，见 openContinuations。
 */
const OPEN_FALLBACK_MS = 300;

/**
 * 算「用户主动开页签」的点击目标。只有这些才推迟编辑器创建。
 *
 * 推迟会让 openFileById 的 afterOpen 拿不到 model（思源的契约是 addTab 返回后
 * 立刻读 tab.model），所以默认不推迟、只在认得的手势上推迟：认错最多白卡一次，
 * 认不出就退回原生行为，不会把「打开到指定块」这类定位弄坏。
 *
 * .b3-list-item 是各面板通用的行（文件树、搜索、书签、反链、大纲）。它们要么不传
 * afterOpen，要么传的是不带参数的 afterOpen（只清 data-opening），所以推迟安全。
 * 用到模型参数的三处入口都不在这个选择器里：openFileByURL、块浮窗的图标栏
 * （.block__popover .block__icons）、属性视图行（.av__row）。
 */
const USER_OPEN_SELECTOR = '.layout-tab-bar [data-type="new"], .b3-list-item';
/** 点击到真正插页签之间隔着一次网络往返（openFileById 先取 blockInfo），留足余量。 */
const USER_OPEN_WINDOW_MS = 600;
let userOpenDeadline = 0;

/** 记录一次「用户主动开页签」的点击。 */
function markUserOpen(): void {
  userOpenDeadline = performance.now() + USER_OPEN_WINDOW_MS;
}

/** 等展开动画结束后立刻建模型的挂起点，按页签头元素索引。 */
const openContinuations = new WeakMap<HTMLElement, () => void>();

/** 动画结束（或决定不animate）时唤醒等着的模型创建。 */
function settleOpen(el: HTMLElement): void {
  const resume = openContinuations.get(el);
  if (!resume) return;
  openContinuations.delete(el);
  resume();
}

/** 思源 Tab 实例里这里用得到的部分。 */
interface DeferrableTab {
  callback?: (tab: unknown) => void;
  __themeDeferred?: boolean;
}

/**
 * 推迟页签的编辑器创建，让展开动画独占主线程。
 *
 * 思源在同一个同步任务里先插页签头、再调 tab.callback 建 Protyle（addTab 的
 * 实现：headersElement.append 在前，callback 在后），而 Protyle 构造会占住主线程
 * 上百毫秒，正好压在展开动画上——动画就一顿一顿的。
 *
 * 这里包住 Wnd 原型上的 addTab，只把 tab.callback 推后：页签头仍立刻插入、
 * 动画照常开始，内容晚一点出现。原型被所有 window 共用，打一次就够。
 */
function deferTabModels(): (() => void) | null {
  const center = (window as unknown as { siyuan?: { layout?: { centerLayout?: { children?: unknown[] } } } }).siyuan
    ?.layout?.centerLayout;
  const first = center?.children?.[0];
  if (!first) return null;
  const proto = Object.getPrototypeOf(first) as {
    addTab?: ((tab: DeferrableTab, ...rest: unknown[]) => unknown) & { __themeDeferPatched?: boolean };
  } | null;
  const original = proto?.addTab;
  if (!proto || typeof original !== 'function' || original.__themeDeferPatched) return null;

  const patched = function (this: unknown, tab: DeferrableTab, ...rest: unknown[]): unknown {
    const callback = tab?.callback;
    /* 只推迟中间区域的页签。侧栏（left/right/bottom）也用 Wnd.addTab 建面板，
     * 但它紧接着读 tab.model（Dock.add 里 this.data[type] = tab.model），推迟会
     * 让那份数据变成 undefined，所以侧栏必须保持同步。 */
    const isCenter = (this as { parent?: { type?: string } } | null)?.parent?.type === 'center';
    const userInitiated = performance.now() < userOpenDeadline;
    /* 用掉即清：避免这次点击的标记顺延到后面某次程序化打开。 */
    if (userInitiated) userOpenDeadline = 0;
    if (isCenter && userInitiated && typeof callback === 'function' && !tab.__themeDeferred) {
      tab.__themeDeferred = true;
      tab.callback = function (this: unknown, t: unknown): void {
        const head = (t as { headElement?: HTMLElement } | null)?.headElement;
        /* 减少动效时不会有插件动画，直接建，别等兜底超时。 */
        if (!head || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
          callback.call(this, t);
          return;
        }
        const resume = (): void => callback.call(this, t);
        openContinuations.set(head, resume);
        window.setTimeout(() => settleOpen(head), OPEN_DURATION + OPEN_FALLBACK_MS);
      };
    }
    return Reflect.apply(original, this, [tab, ...rest]);
  };
  patched.__themeDeferPatched = true;
  proto.addTab = patched;
  return () => {
    proto.addTab = original;
  };
}

/** 进度在 [from, to] 区间内线性 0→1，区间外夹住。 */
function ramp(progress: number, from: number, to: number): number {
  if (progress <= from) return 0;
  return Math.min(1, (progress - from) / (to - from));
}

/**
 * 页签开合动画的几何驱动。
 *
 * 思源关闭页签只写一条内联 max-width:0，200ms 后 remove()。等宽几何下页签的真实
 * 宽度由 flex 分出来、远小于 200 的上限，max-width 收到 0 的前半程完全没有位移，
 * 看起来就是先卡一下再猛收。这里在属性变化落地前把 max-width 换成显式 width，
 * 从当前宽度收到 0，同时把条子的 flex gap 一起收掉，移除那一帧才不会整体平移。
 *
 * 打开侧同理：思源插入元素时不写内联尺寸，新页签会直接以最终宽度出现、邻居瞬移。
 * 这里把它按到 0 再放回去，邻居因为 flex-shrink 会跟着连续伸缩，不需要额外补间。
 *
 * 时长和曲线一律读页签上的计算样式，主题仍是唯一真源，插件不内置任何数值。
 */
export const tabAnimFeature: ThemeFeature = {
  id: 'tab-anim',
  title: { default: 'Tab open/close animation', 'zh-CN': '页签开合动画' },
  mount({ options, disposables }) {
    /* 主题侧用 :root:not([data-ts-tab-anim]) 守着自己的纯 CSS 分支，
     * 见 tab-bar.scss。默认不写属性，卸载即恢复。 */
    document.documentElement.setAttribute('data-ts-tab-anim', 'on');
    disposables.add(toDisposable(() => document.documentElement.removeAttribute('data-ts-tab-anim')));
    disposables.add(insertStyle(STYLE_ID, STYLE_CSS));
    const barSelector =
      typeof options.selector === 'string' && options.selector.trim() ? options.selector.trim() : DEFAULT_BAR_SELECTOR;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const observers = new Map<HTMLElement, MutationObserver>();
    let scheduled = false;
    const gapOf = (bar: HTMLElement): number => {
      const gap = Number.parseFloat(getComputedStyle(bar).columnGap);
      return Number.isFinite(gap) ? gap : 0;
    };

    /**
     * 驱动页签两侧内容的不透明度：左侧是左肩和图标，右侧是右肩和关闭按钮。
     *
     * 页签压到 0 宽时，图标(16×16)和关闭按钮(28×28)不会跟着收缩，而选中态
     * 是 overflow:visible，它们会溢出到页签外面，所以必须一起压暗。
     *
     * 收起是展开的镜像：右边缘先动，所以右侧先隐；左边缘到最后才动，
     * 所以左侧后隐——窗口互换而不是简单取反。
     *
     * 读 WAAPI 的合成进度而不是每帧 getBoundingClientRect：后者要强制布局，
     * 而且 rAF 采样点会漏掉中间帧，算出来的 alpha 是阶梯状的。
     */
    const fadeSides = (el: HTMLElement, anim: Animation, closing: boolean): (() => void) => {
      const write = (progress: number): void => {
        const early = ramp(progress, LEFT_FADE_FROM, LEFT_FADE_TO);
        const late = ramp(progress, RIGHT_FADE_FROM, RIGHT_FADE_TO);
        el.style.setProperty('--ts-left-alpha', (closing ? 1 - late : early).toFixed(3));
        el.style.setProperty('--ts-right-alpha', (closing ? 1 - early : late).toFixed(3));
      };
      let running = true;
      const step = (): void => {
        if (!running || !el.isConnected) return;
        const progress = anim.effect?.getComputedTiming().progress;
        /* progress 在动画结束或被取消后可能是 null，按终点算。 */
        write(typeof progress !== 'number' || !Number.isFinite(progress) ? 1 : progress);
        if (anim.playState === 'running') requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      /* 返回停止函数，由调用方在自己的收尾里调用，避免覆盖 onfinish。 */
      return (): void => {
        running = false;
      };
    };

    /** 思源已经写过 max-width:0 了，先还原出真实宽度再接管。 */
    const animateClose = (bar: HTMLElement, el: HTMLElement): void => {
      if (el.hasAttribute(CLOSING_MARK)) return;
      el.setAttribute(CLOSING_MARK, '');

      const gap = gapOf(bar);
      const duration = CLOSE_DURATION;
      const easing = CLOSE_EASING;

      /* 撤掉思源写的 max-width:0，读回真实宽度。等宽几何下页签的真实宽度是 flex
       * 分出来的、远小于 200 的上限，max-width 收 0 的前半程根本没有位移。
       * 这一次读是整条路径上唯一一次强制布局。 */
      el.style.maxWidth = 'none';
      const width = el.getBoundingClientRect().width;
      if (!(width > 0)) return;

      el.style.flex = '0 0 auto';
      el.style.width = width + 'px';
      el.style.marginRight = '0px';
      /* 起点必须先写成 1：收起时两侧内容本来是可见的，等第一帧 rAF 再写
       * 会先闪一下。 */
      el.style.setProperty('--ts-left-alpha', '1');
      el.style.setProperty('--ts-right-alpha', '1');

      /* 动画必须等到下一帧再启动。思源移除页签前的同步工作（销毁编辑器、重排
       * 布局）会把主线程占住十几毫秒，此时启动的话第一帧画出来就已经走了约 10%
       * 的进度，看起来是先顿一下、再猛地收掉一截。推迟到 rAF 后，第一帧的进度
       * 必然是 0，收起的起点才和点击接得上。
       * 等待时间要从时长里扣掉，否则动画会越过思源 200ms 的移除时刻被截断。 */
      const deadline = performance.now() + CLOSE_BUDGET;
      requestAnimationFrame(() => {
        if (!el.isConnected) return;
        const remaining = deadline - performance.now();
        if (remaining <= 0) {
          el.style.width = '0px';
          el.style.marginRight = -gap + 'px';
          return;
        }
        const anim = el.animate(
          [
            { width: width + 'px', marginRight: '0px' },
            { width: '0px', marginRight: -gap + 'px' },
          ],
          { duration: Math.min(duration, remaining), easing, fill: 'forwards' }
        );
        /* 和展开对称：两侧内容跟着收窄一起淡出。 */
        const stopFade = fadeSides(el, anim, true);
        anim.onfinish = stopFade;
      });
    };

    /** 新插入的页签此刻已经是最终宽度，先记下来，再按到 0 放回去。 */
    const animateOpen = (bar: HTMLElement, el: HTMLElement): void => {
      const target = el.getBoundingClientRect().width;
      if (!(target > 0)) {
        settleOpen(el);
        return;
      }
      const duration = OPEN_DURATION;
      const easing = OPEN_EASING;

      const gap = gapOf(bar);
      /* 立刻按到 0：不这么做的话，插入到下一帧之间会先按最终宽度画一帧，
       * 看起来是「先弹出来再收回去」。 */
      el.style.flex = '0 0 auto';
      el.style.width = '0px';
      el.style.marginRight = -gap + 'px';
      el.style.setProperty('--ts-left-alpha', '0');
      el.style.setProperty('--ts-right-alpha', '0');

      const restore = (): void => {
        el.style.flex = '';
        el.style.width = '';
        el.style.marginRight = '';
        el.style.removeProperty('--ts-left-alpha');
        el.style.removeProperty('--ts-right-alpha');
      };
      /* 等一帧再启动：插入到下一帧之间会先按最终宽度画一帧。
       * 主线程此时是空的——Protyle 创建被 deferTabModels 推迟到了动画之后。 */
      requestAnimationFrame(() => {
        if (!el.isConnected || el.hasAttribute(CLOSING_MARK)) {
          settleOpen(el);
          return;
        }
        const anim = el.animate(
          [
            { width: '0px', marginRight: -gap + 'px' },
            { width: target + 'px', marginRight: '0px' },
          ],
          { duration, easing, fill: 'forwards' }
        );
        const stopFade = fadeSides(el, anim, false);
        anim.onfinish = () => {
          /* 展开没结束就被关掉时，收尾会把收起用的内联样式一起清掉。 */
          stopFade();
          if (!el.isConnected || el.hasAttribute(CLOSING_MARK)) {
            settleOpen(el);
            return;
          }
          anim.cancel();
          restore();
          /* 动画真正结束的这一帧才开始建编辑器。 */
          settleOpen(el);
        };
      });
    };

    const handle = (bar: HTMLElement, records: MutationRecord[]): void => {
      if (reducedMotion?.matches) return;
      const closing: HTMLElement[] = [];
      const opening: HTMLElement[] = [];
      for (const record of records) {
        if (record.type === 'attributes') {
          const target = record.target;
          if (
            target instanceof HTMLElement &&
            target.classList.contains(ITEM) &&
            target.style.maxWidth === CLOSING_MAX_WIDTH
          ) {
            closing.push(target);
          }
          continue;
        }
        for (const node of record.addedNodes) {
          if (!(node instanceof HTMLElement) || !node.classList.contains(ITEM)) continue;
          if (node.classList.contains(READONLY_ITEM)) continue;
          opening.push(node);
        }
      }
      for (const el of closing) animateClose(bar, el);
      for (const el of opening) animateOpen(bar, el);
    };

    const observe = (bar: HTMLElement): void => {
      if (observers.has(bar)) return;
      const observer = new MutationObserver((records) => handle(bar, records));
      /* 必须开 subtree：要监听的是条子下面每个 .item 的 style，不是条子自己。 */
      observer.observe(bar, { childList: true, subtree: true, attributes: true, attributeFilter: ['style'] });
      observers.set(bar, observer);
      disposables.add(toDisposable(() => observer.disconnect()));
    };

    /* 布局树要等思源就绪才有，mount 时可能还拿不到，所以每次 scan 都补一次。 */
    /* 捕获阶段记录用户的开页签点击，供 deferTabModels 判断该不该推迟。 */
    disposables.add(
      addDisposableListener(
        document,
        'click',
        (event) => {
          const target = event.target;
          if (target instanceof Element && target.closest(USER_OPEN_SELECTOR)) markUserOpen();
        },
        { capture: true, passive: true }
      )
    );

    let restoreDefer: (() => void) | null = null;
    const ensureDefer = (): void => {
      if (restoreDefer) return;
      restoreDefer = deferTabModels();
      if (restoreDefer) disposables.add(toDisposable(restoreDefer));
    };

    const scan = (): void => {
      ensureDefer();
      for (const [bar, observer] of observers) {
        if (bar.isConnected) continue;
        observer.disconnect();
        observers.delete(bar);
      }
      for (const bar of document.querySelectorAll<HTMLElement>(barSelector)) {
        if (bar.classList.contains(READONLY_BAR)) continue;
        observe(bar);
      }
    };

    /* 分屏/新窗口的页签条是动态插入的。不在 #layouts 上挂 subtree 观察器——编辑器
     * 每敲一个字都在改 DOM，代价太大——改为在下一次用户操作时补扫。 */
    const scheduleScan = (): void => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        scan();
      });
    };

    scan();
    scheduleScan();
    disposables.add(addDisposableListener(document, 'pointerdown', scheduleScan, { capture: true, passive: true }));
    disposables.add(addDisposableListener(document, 'focusin', scheduleScan, { capture: true, passive: true }));
    disposables.add(addDisposableListener(window, 'resize', scheduleScan, { passive: true }));
  },
};
