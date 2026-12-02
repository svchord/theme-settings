import { addDisposableListener } from '../dom';
import { toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';

const DEFAULT_BAR_SELECTOR = '#layouts .layout-tab-bar';
const READONLY_BAR = 'layout-tab-bar--readonly';
const ITEM = 'item';
const READONLY_ITEM = 'item--readonly';
const CLOSING_MARK = 'data-theme-tab-closing';
/** 思源关闭页签写的就是这个内联值；见 common.js 的 removeTabAction。 */
const CLOSING_MAX_WIDTH = '0px';
const FALLBACK_DURATION = 200;
const FALLBACK_EASING = 'cubic-bezier(0.333, 0.667, 0.667, 1)';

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
export const tabAnimFeature: ThemeFeature = {
  id: 'tab-anim',
  title: { default: 'Tab open/close animation', 'zh-CN': '页签开合动画' },
  mount({ options, disposables }) {
    const barSelector =
      typeof options.selector === 'string' && options.selector.trim() ? options.selector.trim() : DEFAULT_BAR_SELECTOR;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    const observers = new Map<HTMLElement, MutationObserver>();
    let scheduled = false;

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
      el.style.transition = 'none';
      el.style.maxWidth = 'none';
      const width = el.getBoundingClientRect().width;
      if (!(width > 0)) return;

      el.style.flex = '0 0 auto';
      el.style.width = width + 'px';
      el.style.marginRight = '0px';
      void el.offsetWidth;

      /* 思源 remove() 的定时器固定 200ms 且先于这里的动画开始，收起时长上限就是它，
       * 再长就会被移除动作截断。 */
      const closeDuration = Math.min(duration, 200);
      el.style.transition =
        'width ' + closeDuration + 'ms ' + easing + ', margin-right ' + closeDuration + 'ms ' + easing;
      el.style.width = '0px';
      el.style.marginRight = -gap + 'px';
    };

    /** 新插入的页签此刻已经是最终宽度，先记下来，再按到 0 放回去。 */
    const animateOpen = (bar: HTMLElement, el: HTMLElement): void => {
      const target = el.getBoundingClientRect().width;
      const { duration, easing } = timingOf(el);
      if (duration <= 0 || !(target > 0)) return;

      const gap = gapOf(bar);
      el.style.transition = 'none';
      el.style.flex = '0 0 auto';
      el.style.width = '0px';
      el.style.marginRight = -gap + 'px';
      void el.offsetWidth;

      el.style.transition = 'width ' + duration + 'ms ' + easing + ', margin-right ' + duration + 'ms ' + easing;
      el.style.width = target + 'px';
      el.style.marginRight = '0px';

      window.setTimeout(() => {
        /* 展开没结束就被关掉时，收尾会把收起用的内联样式一起清掉。 */
        if (!el.isConnected || el.hasAttribute(CLOSING_MARK)) return;
        el.style.transition = '';
        el.style.flex = '';
        el.style.width = '';
        el.style.marginRight = '';
      }, duration + 60);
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
    disposables.add(addDisposableListener(document, 'pointerdown', scheduleScan, { capture: true, passive: true }));
    disposables.add(addDisposableListener(document, 'focusin', scheduleScan, { capture: true, passive: true }));
    disposables.add(addDisposableListener(window, 'resize', scheduleScan, { passive: true }));
  },
};
