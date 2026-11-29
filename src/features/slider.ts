import { VARS_CHANGED_EVENT } from '../apply/applier';
import type { ThemeFeature } from './types';

const DEFAULT_SELECTOR = '.b3-slider';
const RATIO_PROPERTY = '--slider-ratio';
const ENHANCED_CLASS = 'theme-slider--enhanced';
const TRACK_CLASS = 'theme-slider-track';
const OWNER_ATTRIBUTE = 'data-slider-owner';
/** 按住拖动期间挂在 input 上：CSS 靠它同时压住滚动隐藏和按压态。 */
const DraggingClass = 'theme-slider--dragging';

/** 原生 range 的 min/max 可能为空，按 HTML 默认值处理。 */
function ratioOf(input: HTMLInputElement): number {
  const min = input.min === '' ? 0 : Number(input.min);
  const max = input.max === '' ? 100 : Number(input.max);
  const value = Number(input.value);
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(value) || max <= min) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

/**
 * 滑块的轨道必须拆成两段真实元素才能给出 M3 的非对称圆角：外端 full、
 * 贴缝端 4dp。背景图只能画直角矩形，所以这里把 active/inactive 两段和
 * 视觉 thumb 都做成绝对定位的 span，几何由 JS 算、圆角和颜色由主题 CSS 给。
 * 进度写成 --slider-ratio，动态滚动条靠父级 rotate(90deg) 复用同一套几何。
 */
export const sliderFeature: ThemeFeature = {
  id: 'slider',
  title: { default: 'Slider', 'zh-CN': '滑块' },
  mount({ root, options, signal }) {
    const selector =
      typeof options.selector === 'string' && options.selector.trim() ? options.selector.trim() : DEFAULT_SELECTOR;
    const visuals = new Map<
      HTMLInputElement,
      {
        span: HTMLSpanElement;
        parent: HTMLElement;
        active: HTMLSpanElement;
        inactive: HTMLSpanElement;
      }
    >();

    const resizeObserver =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => scheduleSyncAll()) : undefined;

    const removeVisual = (input: HTMLInputElement): void => {
      const visual = visuals.get(input);
      if (!visual) return;
      visual.span.remove();
      visual.active.remove();
      visual.inactive.remove();
      visuals.delete(input);
      input.style.removeProperty(RATIO_PROPERTY);
      input.classList.remove(ENHANCED_CLASS);
    };

    const syncVisual = (input: HTMLInputElement): void => {
      const parent = input.parentElement;
      if (!parent) return;
      let visual = visuals.get(input);
      if (!visual) {
        /* 热重载或页面重绘会留下没人认领的装饰层（visuals 已随旧模块销毁），
         * 不清掉会和新元素叠成两份、把轨道宽度盖成 0。装饰层按 input 的
         * 归属标记区分，同一父级下其它滑块的装饰层不受影响。 */
        const currentOwner = input.dataset.sliderOwner ?? '';
        for (const orphan of Array.from(parent.children)) {
          if (!orphan.classList.contains('theme-slider-thumb-visual') && !orphan.classList.contains(TRACK_CLASS))
            continue;
          if (orphan.getAttribute(OWNER_ATTRIBUTE) === currentOwner) orphan.remove();
        }
        if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
        const span = document.createElement('span');
        span.className = 'theme-slider-thumb-visual';
        span.setAttribute('aria-hidden', 'true');
        span.style.cssText = 'position:absolute;border-radius:9999px;pointer-events:none;z-index:2;';

        /* 两段轨道：只有真实 border-radius 才能给出 M3 的非对称圆角。 */
        const makeTrack = (modifier: string): HTMLSpanElement => {
          const element = document.createElement('span');
          element.className = `${TRACK_CLASS} ${TRACK_CLASS}--${modifier}`;
          element.setAttribute('aria-hidden', 'true');
          element.style.zIndex = '1';
          return element;
        };
        const active = makeTrack('active');
        const inactive = makeTrack('inactive');

        /* 归属标记：热重载后靠它认出哪些装饰层属于当前 input。 */
        const owner = String(Math.random()).slice(2);
        input.dataset.sliderOwner = owner;
        for (const element of [active, inactive, span]) element.setAttribute(OWNER_ATTRIBUTE, owner);

        parent.append(active, inactive, span);
        visual = { span, parent, active, inactive };
        visuals.set(input, visual);
      }

      const style = getComputedStyle(input);
      const vertical = input.clientHeight > input.clientWidth;
      /* --slider-thumb-length 是「沿轴长度」、--slider-thumb-thickness 是
       * 「跨轴厚度」，两者和朝向无关：横向 thumb 是 4 宽 44 高（沿轴 4），
       * 纵向 thumb 是 44 宽 4 高（沿轴 4），所以这里不用互换。 */
      const length = Number.parseFloat(style.getPropertyValue('--slider-thumb-length')) || 4;
      const thickness = Number.parseFloat(style.getPropertyValue('--slider-thumb-thickness')) || input.clientHeight;
      const trackHeight = Number.parseFloat(style.getPropertyValue('--slider-track-height')) || 12;
      const gap = Number.parseFloat(style.getPropertyValue('--slider-gap')) || 4;
      const ratio = ratioOf(input);

      /* 两种朝向共用一套算法，只是把「沿轴」和「跨轴」映射到不同的 CSS 属性：
       * 横向滑块沿轴是 x（left/width），纵向滑块沿轴是 y（top/height）。
       * 判据用 clientHeight > clientWidth：纵向 range 靠 writing-mode 撑高。 */
      const along = vertical ? input.clientHeight : input.clientWidth;
      const across = vertical ? input.clientWidth : input.clientHeight;

      const center = (along - length) * ratio + length / 2;
      const seamStart = Math.max(0, center - length / 2 - gap);
      const seamEnd = Math.min(along, center + length / 2 + gap);
      const crossOffset = (across - trackHeight) / 2;

      /* 视觉 thumb：沿轴方向是 length，跨轴方向是 thickness。 */
      const spanStart = (along - length) * ratio;
      const spanCross = (across - thickness) / 2;
      visual.span.style.width = `${vertical ? thickness : length}px`;
      visual.span.style.height = `${vertical ? length : thickness}px`;
      visual.span.style.left = `${input.offsetLeft + (vertical ? spanCross : spanStart)}px`;
      visual.span.style.top = `${input.offsetTop + (vertical ? spanStart : spanCross)}px`;
      visual.span.style.backgroundColor = style.color;

      /* 两段轨道在 thumb 两侧各让出 gap；圆角和颜色都由 CSS 给，这里只写几何。 */
      for (const [element, start, end] of [
        [visual.active, 0, seamStart],
        [visual.inactive, seamEnd, along],
      ] as const) {
        /* 跨轴尺寸交给 CSS 的 --slider-track-h：圆角要用它算半高，否则 9999px
         * 与 2px 混用会被浏览器按比例压扁成 0。 */
        element.style.setProperty('--slider-track-h', `${trackHeight}px`);
        const extent = Math.max(0, end - start);
        /* 取整到物理像素：半像素落点会把圆角的抗锯齿摊平到相邻像素。 */
        if (vertical) {
          element.style.left = `${Math.round(input.offsetLeft + crossOffset)}px`;
          element.style.top = `${Math.round(input.offsetTop + start)}px`;
          element.style.width = `${trackHeight}px`;
          element.style.height = `${Math.round(extent)}px`;
        } else {
          element.style.left = `${Math.round(input.offsetLeft + start)}px`;
          element.style.top = `${Math.round(input.offsetTop + crossOffset)}px`;
          element.style.width = `${Math.round(extent)}px`;
          element.style.height = `${trackHeight}px`;
        }
      }
      resizeObserver?.observe(input);
      resizeObserver?.observe(parent);
    };

    const sync = (input: HTMLInputElement): void => {
      input.style.setProperty(RATIO_PROPERTY, ratioOf(input).toFixed(4));
      input.classList.add(ENHANCED_CLASS);
      syncVisual(input);
    };

    const matches = (target: Element): boolean => {
      try {
        return target.matches(selector);
      } catch {
        return false;
      }
    };

    const hasMatchingDescendant = (node: Element): boolean => {
      try {
        return node.querySelector(selector) !== null;
      } catch {
        return false;
      }
    };

    const syncAll = (): void => {
      let found: NodeListOf<HTMLInputElement>;
      try {
        found = root.querySelectorAll<HTMLInputElement>(selector);
      } catch {
        return;
      }
      const current = new Set<HTMLInputElement>();
      for (const input of found) {
        current.add(input);
        sync(input);
      }
      for (const input of visuals.keys()) {
        if (!current.has(input)) removeVisual(input);
      }
    };

    const onInput = (event: Event): void => {
      if (!(event.target instanceof Element) || !matches(event.target)) return;
      sync(event.target as HTMLInputElement);
      /* 捕获阶段先于面板写调色板变量，这里读到的还是旧色；下一拍再整体重读一次，
         其余滑块的 thumb 颜色也才能跟上。 */
      scheduleSyncAll();
    };

    let timer: number | undefined;
    const scheduleSyncAll = (): void => {
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        syncAll();
      }, 0);
    };

    root.addEventListener('input', onInput, { capture: true, signal });
    root.addEventListener('change', onInput, { capture: true, signal });

    /* 触屏上思源会接管滑动条：pointerdown 里 preventDefault 掉原生 range 拖动，
     * 再用 pointermove 直接给 input.value 赋值（见主程序 protyle-scroll 的
     * pointerdown/pointermove 处理）。给 .value 赋值不会派发 input 事件，
     * 装饰层收不到任何通知，拖动期间就完全不动，直到松手 setIndex 才跳一次。
     * 所以在按住期间用 rAF 轮询重算，松手时补最后一帧。 */
    let dragInput: HTMLInputElement | null = null;
    let dragFrame = 0;
    const stopDrag = (): void => {
      if (dragFrame !== 0) cancelAnimationFrame(dragFrame);
      dragFrame = 0;
      if (dragInput) {
        dragInput.classList.remove(DraggingClass);
        sync(dragInput);
      }
      dragInput = null;
    };
    const tickDrag = (): void => {
      if (!dragInput) return;
      sync(dragInput);
      dragFrame = requestAnimationFrame(tickDrag);
    };
    const onPointerDown = (event: Event): void => {
      if (!(event.target instanceof HTMLInputElement) || !matches(event.target)) return;
      stopDrag();
      dragInput = event.target;
      dragInput.classList.add(DraggingClass);
      dragFrame = requestAnimationFrame(tickDrag);
    };
    root.addEventListener('pointerdown', onPointerDown, { capture: true, signal });
    document.addEventListener('pointerup', stopDrag, { capture: true, signal });
    document.addEventListener('pointercancel', stopDrag, { capture: true, signal });
    /* 兜底：思源在 pointerdown 里 setPointerCapture 后事件会被重定向，
     * 万一漏了 pointerup，拖动状态会永久残留（手柄一直停在 2dp）。
     * 这里在每次指针移动时校正：没有按键按下就强制收尾。 */
    document.addEventListener(
      'pointermove',
      (event: Event) => {
        if (dragInput === null) return;
        if (event instanceof PointerEvent && event.buttons === 0) stopDrag();
      },
      { capture: true, passive: true, signal }
    );
    /* 页面切走/失焦时也要收尾，否则类名会留到下次交互。 */
    window.addEventListener('blur', stopDrag, { signal });
    window.addEventListener('resize', scheduleSyncAll, { signal });
    /* 装饰 thumb 的颜色取自计算样式；换种子色后必须重读，否则内联颜色停在旧值。 */
    document.addEventListener(VARS_CHANGED_EVENT, scheduleSyncAll, { signal });

    /* 思源滚动文档时走 setCurrentIndex：直接给 input.value 赋值，不派发 input/change，
     * 也不改 value 属性，所以事件监听和 value 的 attributeFilter 都收不到。
     * 但它改完 value 必然紧跟 updateLabel()，把 "Blocks a/b" 写进滚动条容器的
     * aria-label——那是真实的属性变更，观察它就够，不必去改 input 的取值行为。 */
    const LABEL_ATTRIBUTE = 'aria-label';
    const isBarLabel = (element: Element): boolean =>
      element.hasAttribute(LABEL_ATTRIBUTE) && element.querySelector(selector) !== null;

    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes') {
          const target = record.target;
          if (!(target instanceof Element)) continue;
          if (matches(target) || isBarLabel(target)) return scheduleSyncAll();
          continue;
        }
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (matches(node) || hasMatchingDescendant(node)) return scheduleSyncAll();
        }
      }
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['min', 'max', 'value', LABEL_ATTRIBUTE],
    });
    signal.addEventListener('abort', () => {
      observer.disconnect();
      resizeObserver?.disconnect();
      stopDrag();
      if (timer !== undefined) window.clearTimeout(timer);
    });

    syncAll();
    return () => {
      for (const input of visuals.keys()) removeVisual(input);
    };
  },
};
