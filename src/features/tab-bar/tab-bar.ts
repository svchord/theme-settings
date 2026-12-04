import { addDisposableListener } from '../../dom';
import { insertStyle, toDisposable } from '../../lifecycle';
import type { ThemeFeature } from '../types';
import tabBarCss from './tab-bar.scss?inline';

const DEFAULT_BAR_SELECTOR = '#layouts .layout-tab-bar';
const READONLY_BAR = 'layout-tab-bar--readonly';
const ITEM = 'item';
const READONLY_ITEM = 'item--readonly';
const CLOSING_MARK = 'data-theme-tab-closing';
/**
 * 开合动画期间挂在页签上，让底部那对肩部（::before/::after）的不透明度
 * 交给 --ts-shoulder-left / --ts-shoulder-right 控制，随动画进度淡入淡出。
 */
const ANIMATING_MARK = 'data-theme-tab-animating';
/** 页签样式开关写在 <html> 上；经典模式表示插件完全不介入页签。 */
const TAB_STYLE_ATTRIBUTE = 'data-ts-tab-style';
const TAB_STYLE_CLASSIC = 'classic';
/** 思源关闭页签写的就是这个内联值；见 common.js 的 removeTabAction。 */
const CLOSING_MAX_WIDTH = '0px';
const FALLBACK_DURATION = 200;
const FALLBACK_EASING = 'cubic-bezier(0.333, 0.667, 0.667, 1)';
/** 思源 remove() 的定时器就是 200ms，收起动画必须在这之前收完。 */
const CLOSE_BUDGET = 200;
/**
 * 帧间隔连续正常多久才算重活结束。
 *
 * 按时间而不是帧数：重活期里帧数走得极慢，按帧数计在 240Hz 上只等 25ms，
 * 常常正好卡在思源那波重活的前一刻启动，整段动画都跑在重活里。
 * 实测重活波持续 100ms 以上，要压过它就得等一段更长的连续正常。
 */
const OPEN_SETTLE_MS = 80;
/**
 * 等重活结束的上限。超过它就不再等、直接播动画：重活一直不结束的话宁可
 * 动画卡一点，也不能让页签永远停在 0 宽出不来。
 */
const OPEN_SETTLE_MAX_MS = 400;
/** 超过「正常帧间隔 × 这个倍数」就算重帧。 */
const OPEN_SETTLE_RATIO = 1.6;
/**
 * 左右肩各自的渐显窗口（按动画进度）。
 *
 * 展开时页签的左边缘不动、只向右长（实测 L 全程不变，R 从 0 长到满宽），
 * 所以两个肩部的时机不该一样：
 *   左肩固定在最终位置，页签有一点宽度就该出现 → 早窗口；
 *   右肩跟着移动的右边缘跑，要等边缘快到位才出现 → 晚窗口。
 * 按宽度算会把淡入压成一小段（缓动前段很快），所以用进度。
 */
const SHOULDER_LEFT_FROM = 0;
const SHOULDER_LEFT_TO = 0.1;
const SHOULDER_RIGHT_FROM = 0.6;
const SHOULDER_RIGHT_TO = 0.95;

/** 进度在 [from, to] 区间内线性 0→1，区间外夹住。 */
function ramp(progress: number, from: number, to: number): number {
  if (progress <= from) return 0;
  return Math.min(1, (progress - from) / (to - from));
}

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
    /**
     * 正常帧间隔的估计值，用来判断某一帧是不是被重活拖长了。
     * 取一段采样的中位数而不是单次采样：mount 时主题刚启动，单次很可能落在
     * 重帧上。再夹到 [2, 40]——高刷屏可以低到 4ms，60Hz 是 16.7ms，都不该
     * 出现 999ms 这种把「重帧」判定直接废掉的基准。
     */
    let frameMs = 0;
    {
      const samples: number[] = [];
      let last = 0;
      requestAnimationFrame(function sample(now: number): void {
        if (last) samples.push(now - last);
        last = now;
        if (samples.length < 8) {
          requestAnimationFrame(sample);
          return;
        }
        const sorted = [...samples].sort((a, b) => a - b);
        frameMs = Math.min(40, Math.max(2, sorted[Math.floor(sorted.length / 2)]));
      });
    }

    const gapOf = (bar: HTMLElement): number => {
      const gap = Number.parseFloat(getComputedStyle(bar).columnGap);
      return Number.isFinite(gap) ? gap : 0;
    };

    /**
     * 让底部那对肩部随动画进度淡入淡出，左右各用一条窗口。
     *
     * 收起是展开的镜像：右边缘先动，所以右肩先隐；左边缘到最后才动，
     * 所以左肩后隐——窗口互换而不是简单取反。
     *
     * 读 WAAPI 的合成进度而不是每帧 getBoundingClientRect：后者要强制布局，
     * 而且 rAF 采样点会漏掉中间帧，算出来的 alpha 是阶梯状的。
     */
    const fadeShoulder = (el: HTMLElement, anim: Animation, closing: boolean): (() => void) => {
      const write = (progress: number): void => {
        const early = ramp(progress, SHOULDER_LEFT_FROM, SHOULDER_LEFT_TO);
        const late = ramp(progress, SHOULDER_RIGHT_FROM, SHOULDER_RIGHT_TO);
        const left = closing ? 1 - late : early;
        const right = closing ? 1 - early : late;
        el.style.setProperty('--ts-shoulder-left', left.toFixed(3));
        el.style.setProperty('--ts-shoulder-right', right.toFixed(3));
        /* 页签压到 0 宽时，图标(16×16)和关闭按钮(28×28)都还是全尺寸，会溢出
         * 到页签外面。图标在左边、跟左肩同步；关闭按钮在右边、跟右肩同步。 */
        el.style.setProperty('--ts-icon-alpha', left.toFixed(3));
        el.style.setProperty('--ts-close-alpha', right.toFixed(3));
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
      /* 起点不透明度必须和 ANIMATING_MARK 同一帧写，否则挂上标记那一帧
       * 会读到兜底的 0，满宽的肩部先闪一下。 */
      el.style.setProperty('--ts-shoulder-left', '1');
      el.style.setProperty('--ts-shoulder-right', '1');
      el.style.setProperty('--ts-icon-alpha', '1');
      el.style.setProperty('--ts-close-alpha', '1');
      el.setAttribute(ANIMATING_MARK, '');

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
        /* 和展开对称：肩部跟着收窄一起淡出，不然挂上 ANIMATING_MARK 那一刻
         * 它会从 1 直接掉到 0。 */
        const stopFade = fadeShoulder(el, anim, true);
        anim.onfinish = stopFade;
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
      el.style.setProperty('--ts-shoulder-left', '0');
      el.style.setProperty('--ts-shoulder-right', '0');
      el.style.setProperty('--ts-icon-alpha', '0');
      el.style.setProperty('--ts-close-alpha', '0');
      el.setAttribute(ANIMATING_MARK, '');

      /* 主线程被占住的这段时间浏览器不会绘制，屏幕停在旧画面，所以页签
       * 以 0 宽存在多久用户是看不见的——看见的是主线程恢复后的那一帧。
       * 因此这里的策略是「等重活过去再启动」，而不是放弃动画：放弃会让
       * 页签直接以最终宽度出现，那就是跳变。
       *
       * 重活期里 rAF 本身也会迟到（实测第一帧晚 990ms），所以只按帧间隔
       * 判「是否已经恢复」，不设「等到什么时候就不等了」的硬上限。 */
      const insertedAt = performance.now();
      const restore = (): void => {
        el.style.flex = '';
        el.style.width = '';
        el.style.marginRight = '';
        el.style.removeProperty('--ts-shoulder-left');
        el.style.removeProperty('--ts-shoulder-right');
        el.style.removeProperty('--ts-icon-alpha');
        el.style.removeProperty('--ts-close-alpha');
        el.removeAttribute(ANIMATING_MARK);
      };
      let prev = insertedAt;
      /* 当前这段「连续正常」是从什么时候开始的；0 表示刚遇到重帧。 */
      let calmSince = 0;
      const start = (now: number): void => {
        if (!el.isConnected || el.hasAttribute(CLOSING_MARK)) return;
        const delta = now - prev;
        prev = now;
        if (frameMs > 0 && delta <= frameMs * OPEN_SETTLE_RATIO) {
          if (!calmSince) calmSince = now;
        } else {
          calmSince = 0;
        }
        if ((!calmSince || now - calmSince < OPEN_SETTLE_MS) && now - insertedAt < OPEN_SETTLE_MAX_MS) {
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
        const stopFade = fadeShoulder(el, anim, false);
        anim.onfinish = () => {
          /* 展开没结束就被关掉时，收尾会把收起用的内联样式一起清掉。 */
          stopFade();
          if (!el.isConnected || el.hasAttribute(CLOSING_MARK)) return;
          anim.cancel();
          restore();
        };
      };
      requestAnimationFrame(start);
    };

    const handle = (bar: HTMLElement, records: MutationRecord[]): void => {
      if (reducedMotion?.matches) return;
      /* 经典模式下插件不碰页签：几何交给主题，开合就该是主题自己的样子。
       * 先判掉，省得白扫一遍 records。 */
      if (root.getAttribute(TAB_STYLE_ATTRIBUTE) === TAB_STYLE_CLASSIC) return;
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
    /* 几何和动画是同一件事：样式在 classic 下整份不匹配，动画也在 classic 下直接跳过，
     * 两者共用同一个开关，不可能出现「有几何没动画」的半截状态。 */
    disposables.add(insertStyle('theme-tab-bar', tabBarCss));
    disposables.add(addDisposableListener(document, 'pointerdown', scheduleScan, { capture: true, passive: true }));
    disposables.add(addDisposableListener(document, 'focusin', scheduleScan, { capture: true, passive: true }));
    disposables.add(addDisposableListener(window, 'resize', scheduleScan, { passive: true }));
  },
};
