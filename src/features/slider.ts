import { VARS_CHANGED_EVENT } from '../apply/applier';
import type { ThemeFeature } from './types';

const DEFAULT_SELECTOR = '.b3-slider';
const RATIO_PROPERTY = '--slider-ratio';
const ENHANCED_CLASS = 'theme-slider--enhanced';
const TRACK_CLASS = 'theme-slider-track';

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

        parent.append(active, inactive, span);
        visual = { span, parent, active, inactive };
        visuals.set(input, visual);
      }

      const style = getComputedStyle(input);
      const length = Number.parseFloat(style.getPropertyValue('--slider-thumb-length')) || 4;
      const thickness = Number.parseFloat(style.getPropertyValue('--slider-thumb-thickness')) || input.clientHeight;
      const trackHeight = Number.parseFloat(style.getPropertyValue('--slider-track-height')) || 12;
      const gap = Number.parseFloat(style.getPropertyValue('--slider-gap')) || 4;
      const ratio = ratioOf(input);
      const width = input.clientWidth;

      /* 装饰层是 input 的同级子元素，跟着父级一起旋转。动态滚动条的父级是
       * rotate(90deg)，所以这里一律用未旋转的局部坐标：本地 4×32 的 thumb
       * 转出来正好是横躺的 32×4，无需换算。 */
      const center = (width - length) * ratio + length / 2;
      const top = input.offsetTop + (input.clientHeight - trackHeight) / 2;

      visual.span.style.width = `${length}px`;
      visual.span.style.height = `${thickness}px`;
      visual.span.style.left = `${input.offsetLeft + (width - length) * ratio}px`;
      visual.span.style.top = `${input.offsetTop + (input.clientHeight - thickness) / 2}px`;
      visual.span.style.backgroundColor = style.color;

      /* 两段轨道在 thumb 两侧各让出 gap；圆角和颜色都由 CSS 给，这里只写几何。 */
      const seamStart = Math.max(0, center - length / 2 - gap);
      const seamEnd = Math.min(width, center + length / 2 + gap);

      for (const [element, start, end] of [
        [visual.active, 0, seamStart],
        [visual.inactive, seamEnd, width],
      ] as const) {
        /* 高度交给 CSS 的 --slider-track-h：圆角要用它算半高，否则 9999px
         * 与 2px 混用会被浏览器按比例压扁成 0。 */
        element.style.setProperty('--slider-track-h', `${trackHeight}px`);
        /* 取整到物理像素：半像素落点会把圆角的抗锯齿摊平到相邻像素。 */
        element.style.left = `${Math.round(input.offsetLeft + start)}px`;
        element.style.top = `${Math.round(top)}px`;
        element.style.width = `${Math.round(Math.max(0, end - start))}px`;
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
    window.addEventListener('resize', scheduleSyncAll, { signal });
    /* 装饰 thumb 的颜色取自计算样式；换种子色后必须重读，否则内联颜色停在旧值。 */
    document.addEventListener(VARS_CHANGED_EVENT, scheduleSyncAll, { signal });

    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes') {
          const target = record.target;
          if (target instanceof Element && matches(target)) return scheduleSyncAll();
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
      attributeFilter: ['min', 'max', 'value'],
    });
    signal.addEventListener('abort', () => {
      observer.disconnect();
      resizeObserver?.disconnect();
      if (timer !== undefined) window.clearTimeout(timer);
    });

    syncAll();
    return () => {
      for (const input of visuals.keys()) removeVisual(input);
    };
  },
};
