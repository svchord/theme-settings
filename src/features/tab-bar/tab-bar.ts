import { addDisposableListener } from '../../dom';
import { insertStyle, toDisposable } from '../../lifecycle';
import type { ThemeFeature } from '../types';
import tabBarCss from './tab-bar.scss?inline';

const DEFAULT_BAR_SELECTOR = '#layouts .layout-tab-bar';
const READONLY_BAR = 'layout-tab-bar--readonly';
const ITEM = 'item';
const READONLY_ITEM = 'item--readonly';
const CLOSING_MARK = 'data-theme-tab-closing';
/** 页签样式开关写在 <html> 上；经典模式表示插件完全不介入页签。 */
const TAB_STYLE_ATTRIBUTE = 'data-ts-tab-style';
const TAB_STYLE_CLASSIC = 'classic';
/** 思源关闭页签写的就是这个内联值；见 common.js 的 removeTabAction。 */
const CLOSING_MAX_WIDTH = '0px';
const FALLBACK_DURATION = 200;
const FALLBACK_EASING = 'cubic-bezier(0.333, 0.667, 0.667, 1)';
/** 思源 remove() 的定时器就是 200ms，收起动画必须在这之前收完。 */
const CLOSE_BUDGET = 200;
/** 展开动画最多为等一个正常帧推迟几帧，超了就照常启动。 */
const OPEN_SETTLE_FRAMES = 3;
/** 超过「正常帧间隔 × 这个倍数」就算重帧。 */
const OPEN_SETTLE_RATIO = 1.6;

/** transition-timing-function 里 cubic-bezier() 自带逗号，不能按逗号裸切。 */
function splitList(value: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value[i];
    if (ch === '(') depth += 1;
    else if (ch === ')') depth -= 1;
    else if (ch === ',' && depth === 0) {
      parts.push(value.slice(start, i).trim());
      start = i + 1;
    }
  }
  parts.push(value.slice(start).trim());
  return parts;
}

function timingOf(el: Element): { duration: number; easing: string } {
  const style = getComputedStyle(el);
  const duration = Number.parseFloat(splitList(style.transitionDuration)[0] ?? '');
  const easing = splitList(style.transitionTimingFunction)[0] ?? '';
  return {
    duration: Number.isFinite(duration) ? duration * 1000 : FALLBACK_DURATION,
    easing: easing && easing !== 'normal' ? easing : FALLBACK_EASING,
  };
}

/**
 * 页签开合动画的几何驱动。
 *
 * 思源关闭页签只写一条内联 max-width:0，200ms 后 remove()。等宽几何下页签的真实
 * 宽度由 flex 分出来、远小于 232 的上限，max-width 收到 0 的前半程完全没有位移，
 * 看起来就是先卡一下再猛收。这里在属性变化落地前把 max-width 换成显式 width，
 * 从当前宽度收到 0，同时把条子的 flex gap 一起收掉，移除那一帧才不会整体平移。
 *
 * 打开侧同理：思源插入元素时不写内联尺寸，新页签会直接以最终宽度出现、邻居瞬移。
 * 这里把它按到 0 再放回去，邻居因为 flex-shrink 会跟着连续伸缩，不需要额外补间。
 *
 * 时长和曲线一律读页签上的计算样式，主题仍是唯一真源，插件不内置任何数值。
 */
export const tabBarFeature: ThemeFeature = {
  id: 'tab-bar',
  title: { default: 'Tab bar', 'zh-CN': '页签栏' },
  mount({ root, options, disposables }) {
    const barSelector =
      typeof options.selector === 'string' && options.selector.trim() ? options.selector.trim() : DEFAULT_BAR_SELECTOR;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const observers = new Map<HTMLElement, MutationObserver>();
    let scheduled = false;
    /** 正常帧间隔，mount 时量一次；用来判断某一帧是不是被思源的重活拖长了。 */
    let frameMs = 0;
    requestAnimationFrame((first) => {
      requestAnimationFrame((second) => {
        frameMs = second - first;
      });
    });

    const gapOf = (bar: HTMLElement): number => {
      const gap = Number.parseFloat(getComputedStyle(bar).columnGap);
      return Number.isFinite(gap) ? gap : 0;
    };

    /** 思源已经写过 max-width:0 了，先还原出真实宽度再接管。 */
    const animateClose = (bar: HTMLElement, el: HTMLElement): void => {
      if (el.hasAttribute(CLOSING_MARK)) return;
      el.setAttribute(CLOSING_MARK, '');

      const gap = gapOf(bar);
      const { duration, easing } = timingOf(el);
      if (duration <= 0) return;

      /* 撤掉思源写的 max-width:0，读回真实宽度。等宽几何下页签的真实宽度是 flex
       * 分出来的、远小于 232 的上限，max-width 收 0 的前半程根本没有位移。
       * 这一次读是整条路径上唯一一次强制布局。 */
      el.style.maxWidth = 'none';
      const width = el.getBoundingClientRect().width;
      if (!(width > 0)) return;

      el.style.flex = '0 0 auto';
      el.style.width = width + 'px';
      el.style.marginRight = '0px';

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
        el.animate(
          [
            { width: width + 'px', marginRight: '0px' },
            { width: '0px', marginRight: -gap + 'px' },
          ],
          { duration: Math.min(duration, remaining), easing, fill: 'forwards' }
        );
      });
    };

    /** 新插入的页签此刻已经是最终宽度，先记下来，再按到 0 放回去。 */
    const animateOpen = (bar: HTMLElement, el: HTMLElement): void => {
      const target = el.getBoundingClientRect().width;
      const { duration, easing } = timingOf(el);
      if (duration <= 0 || !(target > 0)) return;

      const gap = gapOf(bar);
      /* 立刻按到 0：不这么做的话，插入到下一帧之间会先按最终宽度画一帧，
       * 看起来是「先弹出来再收回去」。 */
      el.style.flex = '0 0 auto';
      el.style.width = '0px';
      el.style.marginRight = -gap + 'px';

      /* 同样等下一帧再启动。这里还有一个额外原因：思源插入页签时连带把整篇
       * 编辑器的 DOM 一起塞进来，这一帧的布局本身就很重；用 WAAPI 给出显式
       * 起点就不需要 void offsetWidth 那次强制布局，省掉一次全文档重排。
       *
       * 而且插入后的头几帧经常是被拉长的重帧，在重帧上启动的话第一帧画出来
       * 就已经跳了两三帧的量。这里等到一个间隔正常的帧再启动，最多等
       * OPEN_SETTLE_FRAMES 帧，免得重帧一直不结束把展开无限推迟。 */
      let last = performance.now();
      let waited = 0;
      const start = (now: number): void => {
        if (!el.isConnected || el.hasAttribute(CLOSING_MARK)) return;
        const delta = now - last;
        last = now;
        if (frameMs > 0 && delta > frameMs * OPEN_SETTLE_RATIO && waited < OPEN_SETTLE_FRAMES) {
          waited += 1;
          requestAnimationFrame(start);
          return;
        }
        const anim = el.animate(
          [
            { width: '0px', marginRight: -gap + 'px' },
            { width: target + 'px', marginRight: '0px' },
          ],
          { duration, easing, fill: 'forwards' }
        );
        anim.onfinish = () => {
          /* 展开没结束就被关掉时，收尾会把收起用的内联样式一起清掉。 */
          if (!el.isConnected || el.hasAttribute(CLOSING_MARK)) return;
          anim.cancel();
          el.style.flex = '';
          el.style.width = '';
          el.style.marginRight = '';
        };
      };
      requestAnimationFrame(start);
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
      /* 经典模式下插件不碰页签：几何交给主题，开合就该是主题自己的样子。 */
      if (root.getAttribute(TAB_STYLE_ATTRIBUTE) === TAB_STYLE_CLASSIC) return;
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

    const scan = (): void => {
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
    /* 几何和动画是同一件事：样式在 classic 下整份不匹配，动画也在 classic 下直接跳过，
     * 两者共用同一个开关，不可能出现「有几何没动画」的半截状态。 */
    disposables.add(insertStyle('theme-tab-bar', tabBarCss));
    disposables.add(addDisposableListener(document, 'pointerdown', scheduleScan, { capture: true, passive: true }));
    disposables.add(addDisposableListener(document, 'focusin', scheduleScan, { capture: true, passive: true }));
    disposables.add(addDisposableListener(window, 'resize', scheduleScan, { passive: true }));
  },
};
