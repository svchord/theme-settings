import { VARS_CHANGED_EVENT } from '../apply/applier';
import type { ThemeFeature } from './types';

const DEFAULT_SELECTOR = '.b3-slider';
const RATIO_PROPERTY = '--slider-ratio';
const ENHANCED_CLASS = 'theme-slider--enhanced';

/** 原生 range 的 min/max 可能为空，按 HTML 默认值处理。 */
function ratioOf(input: HTMLInputElement): number {
  const min = input.min === '' ? 0 : Number(input.min);
  const max = input.max === '' ? 100 : Number(input.max);
  const value = Number(input.value);
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(value) || max <= min) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

/**
 * 把滑块的实时进度写成 --slider-ratio，并补一个带 border-radius 的装饰 thumb：
 * background-image 做不出真正的圆角手柄。普通滑块和动态滚动条使用同一套比例逻辑，
 * 动态滚动条的横向外观由父级 rotate(90deg) 和同一组几何参数得到。
 */
export const sliderFeature: ThemeFeature = {
  id: 'slider',
  title: { default: 'Slider', 'zh-CN': '滑块' },
  settings: [
    {
      id: 'slider-enhanced',
      type: 'switch',
      title: { default: 'Enhanced slider', 'zh-CN': '滑块增强' },
      description: {
        default: 'Syncs slider progress from its actual value. Turn off to use the CSS-only fallback.',
        'zh-CN': '由插件实时同步滑块进度；关闭后回退到纯 CSS 的进度显示。',
      },
      default: true,
      apply: { kind: 'attribute', name: 'data-theme-slider', on: 'on', off: 'off' },
    },
  ],
  mount({ root, options, getValues, signal }) {
    const selector =
      typeof options.selector === 'string' && options.selector.trim() ? options.selector.trim() : DEFAULT_SELECTOR;
    const isEnabled = () => getValues()['slider-enhanced'] !== false;
    const applied = new Set<HTMLInputElement>();
    const visuals = new Map<
      HTMLInputElement,
      { span: HTMLSpanElement; parent: HTMLElement; position: string; backgroundImage: string }
    >();
    const resizeObserver =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => scheduleSyncAll()) : undefined;

    const removeVisual = (input: HTMLInputElement): void => {
      const visual = visuals.get(input);
      if (!visual) return;
      visual.span.remove();
      visual.parent.style.position = visual.position;
      if (visual.backgroundImage) input.style.setProperty('background-image', visual.backgroundImage);
      else input.style.removeProperty('background-image');
      visuals.delete(input);
    };

    const syncVisual = (input: HTMLInputElement): void => {
      const parent = input.parentElement;
      if (!parent) return;
      let visual = visuals.get(input);
      if (!visual) {
        const position = parent.style.position;
        if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
        const span = document.createElement('span');
        span.className = 'theme-slider-thumb-visual';
        span.setAttribute('aria-hidden', 'true');
        span.style.cssText = 'position:absolute;border-radius:9999px;pointer-events:none;z-index:2;';
        parent.append(span);
        visual = { span, parent, position, backgroundImage: input.style.getPropertyValue('background-image') };
        visuals.set(input, visual);
      }

      const style = getComputedStyle(input);
      const length = Number.parseFloat(style.getPropertyValue('--slider-thumb-length')) || 4;
      const thickness = Number.parseFloat(style.getPropertyValue('--slider-thumb-thickness')) || input.clientHeight;
      const ratio = ratioOf(input);
      visual.span.style.width = `${length}px`;
      visual.span.style.height = `${thickness}px`;
      visual.span.style.left = `${input.offsetLeft + (input.clientWidth - length) * ratio}px`;
      visual.span.style.top = `${input.offsetTop + (input.clientHeight - thickness) / 2}px`;
      visual.span.style.backgroundColor = style.color;
      resizeObserver?.observe(input);
      resizeObserver?.observe(parent);
      /* overlay 负责视觉 thumb，避免 CSS 背景图始终是直角矩形。 */
      input.style.setProperty('background-image', 'none');
    };

    const sync = (input: HTMLInputElement): void => {
      if (!isEnabled()) {
        input.style.removeProperty(RATIO_PROPERTY);
        input.classList.remove(ENHANCED_CLASS);
        removeVisual(input);
        applied.delete(input);
        return;
      }
      input.style.setProperty(RATIO_PROPERTY, ratioOf(input).toFixed(4));
      input.classList.add(ENHANCED_CLASS);
      syncVisual(input);
      applied.add(input);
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
      if (isEnabled()) {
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
        for (const input of applied) {
          if (current.has(input)) continue;
          input.style.removeProperty(RATIO_PROPERTY);
          input.classList.remove(ENHANCED_CLASS);
          removeVisual(input);
          applied.delete(input);
        }
        return;
      }
      for (const input of applied) {
        input.style.removeProperty(RATIO_PROPERTY);
        input.classList.remove(ENHANCED_CLASS);
        removeVisual(input);
      }
      applied.clear();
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
          if (
            target === root &&
            (record.attributeName === 'data-theme-slider' ||
              record.attributeName === 'data-theme-mode' ||
              record.attributeName === 'data-rc-style')
          )
            return scheduleSyncAll();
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
      attributeFilter: ['min', 'max', 'value', 'data-theme-slider', 'data-theme-mode', 'data-rc-style'],
    });
    signal.addEventListener('abort', () => {
      observer.disconnect();
      resizeObserver?.disconnect();
      if (timer !== undefined) window.clearTimeout(timer);
    });

    syncAll();
    return () => {
      for (const input of applied) {
        input.style.removeProperty(RATIO_PROPERTY);
        input.classList.remove(ENHANCED_CLASS);
        removeVisual(input);
      }
      applied.clear();
    };
  },
};
