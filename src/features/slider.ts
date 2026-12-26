import { VARS_CHANGED_EVENT } from '../apply/applier';
import { addDisposableListener } from '../dom';
import { toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';

const DEFAULT_SELECTOR = '.b3-slider';
// 轨道和手柄是 input 的兄弟节点，几何和颜色要通过共同的父级传递。
const THEME_PROPERTIES = [
  '--slider-thumb-length',
  '--slider-thumb-thickness',
  '--slider-track-height',
  '--slider-gap',
] as const;
const COLOR_PROPERTY = '--slider-color';
const ENHANCED_CLASS = 'theme-slider--enhanced';
const TRACK_CLASS = 'theme-slider-track';
const DECORATION = 'span.theme-slider-thumb-visual[data-slider-owner], span.theme-slider-track[data-slider-owner]';
/** 按住拖动期间挂在 input 上：CSS 靠它压住按压态。 */
const DRAGGING_CLASS = 'theme-slider--dragging';

/** 原生 range 的 min/max 可能为空，按 HTML 默认值处理。 */
function ratioOf(input: HTMLInputElement): number {
  const min = input.min === '' ? 0 : Number(input.min);
  const max = input.max === '' ? 100 : Number(input.max);
  const value = Number(input.value);
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(value) || max <= min) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

// 只恢复仍由滑块持有的内联值。宿主接手后，后续重测也不能抹掉它的修改。
function sliderStyles(style: CSSStyleDeclaration) {
  const properties = new Map<string, { before: string; priority: string; written: string }>();
  return {
    write(name: string, value: string) {
      const current = style.getPropertyValue(name);
      const priority = style.getPropertyPriority(name);
      const previous = properties.get(name);
      if (previous && (current !== previous.written || priority)) return;
      if (current === value && !priority) return;
      style.setProperty(name, value);
      if (previous) previous.written = value;
      else properties.set(name, { before: current, priority, written: value });
    },
    restore() {
      for (const [name, { before, priority, written }] of properties) {
        if (style.getPropertyValue(name) === written && !style.getPropertyPriority(name)) {
          style.setProperty(name, before, priority);
        }
      }
    },
  };
}

export const sliderFeature: ThemeFeature = {
  id: 'slider',
  mount({ root, options, disposables }) {
    const selector =
      typeof options.selector === 'string' && options.selector.trim() ? options.selector.trim() : DEFAULT_SELECTOR;
    // 轨道共用父级的 CSS 变量。同级多个滑块用 null 标记，保留原生外观。
    const candidates = new Map<HTMLElement, HTMLInputElement | null>();
    const custom = selector !== DEFAULT_SELECTOR;
    const eligible = (element: Element): element is HTMLInputElement =>
      element instanceof HTMLInputElement && element.type === 'range';
    const matches = (target: Element) => eligible(target) && target.matches(selector);
    const visuals = new Map<
      HTMLInputElement,
      {
        span: HTMLSpanElement;
        parent: HTMLElement;
        styles: ReturnType<typeof sliderStyles>;
        active: HTMLSpanElement;
        inactive: HTMLSpanElement;
      }
    >();

    /* ResizeObserver 在布局完成后回调，布局树干净，此时量 clientWidth/offsetLeft 不触发重排。 */
    const resizeObserver =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => scheduleSyncAll(true)) : undefined;

    const removeVisual = (input: HTMLInputElement): void => {
      const visual = visuals.get(input);
      if (!visual) return;
      input.classList.remove(ENHANCED_CLASS);
      resizeObserver?.unobserve(input);
      visual.span.remove();
      visual.active.remove();
      visual.inactive.remove();
      visuals.delete(input);
      resizeObserver?.unobserve(visual.parent);
      visual.styles.restore();
    };

    const sync = (input: HTMLInputElement, measureGeometry = false, mirrorColor = true): void => {
      const parent = input.parentElement;
      if (!parent || candidates.get(parent) !== input || !root.contains(input) || !matches(input))
        return removeVisual(input);
      let visual = visuals.get(input);
      if (visual && [visual.span, visual.active, visual.inactive].some((el) => el.parentElement !== parent)) {
        removeVisual(input);
        visual = undefined;
      }
      if (!visual) {
        measureGeometry = true;
        // 热重载时只清理本插件遗留的装饰。
        for (const orphan of Array.from(parent.children)) if (orphan.matches(DECORATION)) orphan.remove();
        const styles = sliderStyles(parent.style);
        if (getComputedStyle(parent).position === 'static') styles.write('position', 'relative');
        resizeObserver?.observe(parent);
        const span = document.createElement('span');
        span.className = 'theme-slider-thumb-visual';
        span.setAttribute('aria-hidden', 'true');
        span.style.cssText = 'position:absolute;pointer-events:none;z-index:2;';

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

        for (const element of [active, inactive, span]) element.dataset.sliderOwner = '';

        parent.append(active, inactive, span);
        visual = { span, parent, active, inactive, styles };
        visuals.set(input, visual);
        resizeObserver?.observe(input);
      }

      // 拖动时只同步比例。换色刚重写样式表，此时读布局几何会强制整页重排。
      const { write } = visual.styles;
      write('--slider-ratio', ratioOf(input).toFixed(4));
      if (measureGeometry) {
        const vertical = input.clientHeight > input.clientWidth;
        const along = vertical ? input.clientHeight : input.clientWidth;
        const across = vertical ? input.clientWidth : input.clientHeight;
        write('--slider-x', input.offsetLeft + 'px');
        write('--slider-y', input.offsetTop + 'px');
        write('--slider-along', along + 'px');
        write('--slider-across', across + 'px');
        const style = getComputedStyle(input);
        for (const name of THEME_PROPERTIES) {
          const value = style.getPropertyValue(name).trim();
          if (value) write(name, value);
        }
        write(COLOR_PROPERTY, style.color);
      } else if (mirrorColor) {
        write(COLOR_PROPERTY, getComputedStyle(input).color);
      }
      // 主题凭这个标记隐藏原生轨道；替代节点与几何未就绪时要保留原生视觉。
      if (!input.classList.contains(ENHANCED_CLASS)) input.classList.add(ENHANCED_CLASS);
      // :only-child 等选择器会被装饰本身破坏，当前结构下退回原生。
      if (custom && !input.matches(selector)) removeVisual(input);
    };

    const hasMatchingDescendant = (node: Element) =>
      node.childElementCount > 0 && node.querySelector(selector) !== null;

    const syncAll = (measureGeometry = false, scan = true): void => {
      if (!scan) {
        for (const input of visuals.keys()) sync(input, measureGeometry);
        return;
      }
      candidates.clear();
      for (const input of root.querySelectorAll(selector)) {
        if (!eligible(input) || !input.parentElement) continue;
        const parent = input.parentElement;
        candidates.set(parent, candidates.has(parent) ? null : input);
      }
      for (const [input, visual] of visuals) {
        if (candidates.get(visual.parent) !== input) removeVisual(input);
      }
      for (const input of candidates.values()) if (input) sync(input, measureGeometry);
      // 扫描是同步的，丢弃本次装饰产生的变更，避免失配、卸载、重新命中的循环。
      if (custom) observer.takeRecords();
    };

    const onInput = (event: Event): void => {
      if (!(event.target instanceof HTMLInputElement) || !visuals.has(event.target)) return;
      // 取色拖动只改本地预览，真正换色后由 VARS_CHANGED_EVENT 统一刷新。
      const preview = !!event.target.closest('.theme-settings-color-panel');
      sync(event.target, false, !preview);
      if (!preview) scheduleSyncAll();
    };

    let timer: number | undefined;
    let pendingMeasure = false;
    let pendingScan = false;
    const scheduleSyncAll = (measureGeometry = false, scan = false): void => {
      pendingScan ||= scan;
      pendingMeasure = pendingMeasure || measureGeometry;
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        const measure = pendingMeasure;
        pendingMeasure = false;
        const scan = pendingScan;
        pendingScan = false;
        syncAll(measure, scan);
      }, 0);
    };

    disposables.add(addDisposableListener(root, 'input', onInput, { capture: true }));
    disposables.add(addDisposableListener(root, 'change', onInput, { capture: true }));

    // 思源触屏拖动直接赋值 input.value，不派发 input。按住期间用 rAF 跟随，松手补最后一帧。
    let dragInput: HTMLInputElement | null = null;
    let dragFrame = 0;
    const stopDrag = (): void => {
      if (dragFrame !== 0) cancelAnimationFrame(dragFrame);
      dragFrame = 0;
      if (dragInput) {
        dragInput.classList.remove(DRAGGING_CLASS);
        if (visuals.has(dragInput)) sync(dragInput);
      }
      dragInput = null;
    };
    const tickDrag = (): void => {
      if (!dragInput || !visuals.has(dragInput)) return stopDrag();
      // 拖动期间每帧只写 --slider-ratio，不读样式也不读几何，避免与其它 rAF 换色写样式叠加触发强制重排。
      sync(dragInput, false, false);
      dragFrame = requestAnimationFrame(tickDrag);
    };
    const onPointerDown = (event: Event): void => {
      if (!(event.target instanceof HTMLInputElement) || !visuals.has(event.target)) return;
      stopDrag();
      dragInput = event.target;
      dragInput.classList.add(DRAGGING_CLASS);
      dragFrame = requestAnimationFrame(tickDrag);
    };
    disposables.add(addDisposableListener(root, 'pointerdown', onPointerDown, { capture: true }));
    disposables.add(addDisposableListener(document, 'pointerup', stopDrag, { capture: true }));
    disposables.add(addDisposableListener(document, 'pointercancel', stopDrag, { capture: true }));
    // 指针捕获可能让页面错过 pointerup。
    disposables.add(
      addDisposableListener(
        document,
        'pointermove',
        (event: Event) => {
          if (dragInput === null) return;
          if (event instanceof PointerEvent && event.buttons === 0) stopDrag();
        },
        { capture: true, passive: true }
      )
    );
    /* 页面切走/失焦时也要收尾，否则类名会留到下次交互。 */
    disposables.add(addDisposableListener(window, 'blur', stopDrag));
    disposables.add(addDisposableListener(window, 'resize', () => scheduleSyncAll(true)));
    /* 装饰 thumb 的颜色取自计算样式；换种子色后必须重读，否则内联颜色停在旧值。 */
    disposables.add(addDisposableListener(document, VARS_CHANGED_EVENT, () => scheduleSyncAll()));

    // 文档滚动时宿主直接修改 value，紧随其后的 aria-label 更新才是可观察的信号。
    const LABEL_ATTRIBUTE = 'aria-label';
    const observer = new MutationObserver((records) => {
      // 自定义选择器可能依赖任意祖先属性或同级结构，按批次重新匹配。
      if (custom) return scheduleSyncAll(false, true);
      for (const record of records) {
        if (record.type === 'attributes') {
          const target = record.target;
          if (!(target instanceof Element)) continue;
          // 明暗改变只替换主题令牌，插件变量 CSS 相同时不会再广播。
          if (target === root && record.attributeName === 'data-theme-mode') scheduleSyncAll();
          else if (target instanceof HTMLInputElement) {
            const matched = matches(target);
            if (
              visuals.has(target) !== matched ||
              (target.parentElement && candidates.get(target.parentElement) === null)
            ) {
              scheduleSyncAll(false, true);
            } else if (matched) sync(target, false, false);
          } else if (record.attributeName === LABEL_ATTRIBUTE && target.childElementCount) {
            for (const input of target.querySelectorAll<HTMLInputElement>(selector))
              if (input instanceof HTMLInputElement && visuals.has(input)) sync(input, false, false);
          }
          continue;
        }
        for (const node of record.removedNodes) {
          if (!(node instanceof Element)) continue;
          if (
            node.matches(DECORATION) ||
            (node instanceof HTMLInputElement && (node.type === 'range' || visuals.has(node))) ||
            hasMatchingDescendant(node)
          )
            return scheduleSyncAll(false, true);
        }
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (matches(node) || hasMatchingDescendant(node)) return scheduleSyncAll(false, true);
        }
      }
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: custom
        ? undefined
        : ['min', 'max', 'value', 'type', 'step', 'disabled', 'class', LABEL_ATTRIBUTE, 'data-theme-mode'],
    });
    disposables.add(
      toDisposable(() => {
        observer.disconnect();
        resizeObserver?.disconnect();
        stopDrag();
        if (timer !== undefined) window.clearTimeout(timer);
        for (const input of [...visuals.keys()]) removeVisual(input);
        candidates.clear();
      })
    );

    syncAll();
  },
};
