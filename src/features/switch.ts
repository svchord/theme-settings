import { addDisposableListener } from '../dom';
import { toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';

const SELECTOR = '.b3-switch';
const ENHANCED_CLASS = 'theme-switch--enhanced';
const VISUAL_CLASS = 'theme-switch';
const DECORATION = 'span.theme-switch[data-switch-owner]';
const SVG_NS = 'http://www.w3.org/2000/svg';
const CHECK_PATH = 'M6.3667 12L2.5667 8.2L3.5167 7.25L6.3667 10.1L12.4833 3.9833L13.4333 4.9333L6.3667 12Z';

interface ParentState {
  wrote: boolean;
  before: string;
  priority: string;
}

export const switchFeature: ThemeFeature = {
  id: 'switch',
  mount({ root, disposables }) {
    const visuals = new Map<HTMLInputElement, { span: HTMLSpanElement; parent: HTMLElement }>();
    const parentStates = new Map<HTMLElement, ParentState>();
    const resizeObserver =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => scheduleSyncAll(true)) : undefined;

    const eligible = (element: Element): element is HTMLInputElement =>
      element instanceof HTMLInputElement && element.type === 'checkbox' && element.matches(SELECTOR);

    const hasVisualIn = (parent: HTMLElement): boolean => {
      for (const visual of visuals.values()) if (visual.parent === parent) return true;
      return false;
    };

    const releaseParent = (parent: HTMLElement): void => {
      if (hasVisualIn(parent)) return;
      resizeObserver?.unobserve(parent);
      const state = parentStates.get(parent);
      parentStates.delete(parent);
      if (!state?.wrote) return;
      const style = parent.style;
      if (style.getPropertyValue('position') === 'relative' && !style.getPropertyPriority('position')) {
        style.setProperty('position', state.before, state.priority);
      }
    };

    const ensurePositioned = (parent: HTMLElement): void => {
      if (parentStates.has(parent)) return;
      const style = parent.style;
      if (getComputedStyle(parent).position !== 'static') {
        parentStates.set(parent, { wrote: false, before: '', priority: '' });
        return;
      }
      const before = style.getPropertyValue('position');
      const priority = style.getPropertyPriority('position');
      style.setProperty('position', 'relative');
      parentStates.set(parent, { wrote: true, before, priority });
    };

    const removeVisual = (input: HTMLInputElement): void => {
      const visual = visuals.get(input);
      if (!visual) return;
      input.classList.remove(ENHANCED_CLASS);
      resizeObserver?.unobserve(input);
      visual.span.remove();
      visuals.delete(input);
      releaseParent(visual.parent);
    };

    const createVisual = (input: HTMLInputElement): HTMLSpanElement => {
      const span = document.createElement('span');
      span.className = VISUAL_CLASS;
      span.setAttribute('aria-hidden', 'true');
      span.dataset.switchOwner = '';
      span.style.position = 'absolute';
      span.style.pointerEvents = 'none';
      span.style.zIndex = '1';

      const state = document.createElement('span');
      state.className = 'theme-switch__state';
      const thumb = document.createElement('span');
      thumb.className = 'theme-switch__thumb';
      const icon = document.createElementNS(SVG_NS, 'svg');
      icon.setAttribute('class', 'theme-switch__icon');
      icon.setAttribute('viewBox', '0 0 16 16');
      icon.setAttribute('aria-hidden', 'true');
      icon.setAttribute('focusable', 'false');
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', CHECK_PATH);
      icon.append(path);
      thumb.append(icon);
      span.append(state, thumb);
      input.after(span);
      return span;
    };

    const measure = (input: HTMLInputElement, span: HTMLSpanElement): void => {
      span.style.left = input.offsetLeft + 'px';
      span.style.top = input.offsetTop + 'px';
      span.style.width = input.offsetWidth + 'px';
      span.style.height = input.offsetHeight + 'px';
    };

    const sync = (input: HTMLInputElement, measureGeometry = false): void => {
      const parent = input.parentElement;
      if (!parent || !eligible(input) || !root.contains(input)) return removeVisual(input);
      let visual = visuals.get(input);
      if (
        visual &&
        (visual.parent !== parent ||
          visual.span.parentElement !== parent ||
          visual.span.previousElementSibling !== input)
      ) {
        removeVisual(input);
        visual = undefined;
      }
      if (!visual) {
        measureGeometry = true;
        ensurePositioned(parent);
        const span = createVisual(input);
        visual = { span, parent };
        visuals.set(input, visual);
        resizeObserver?.observe(input);
        resizeObserver?.observe(parent);
      }
      if (measureGeometry) measure(input, visual.span);
      // 专属视觉节点和几何就绪后才隐藏宿主原生开关，避免异常时只剩空白。
      if (!input.classList.contains(ENHANCED_CLASS)) input.classList.add(ENHANCED_CLASS);
    };

    let observer: MutationObserver | undefined;
    const syncAll = (measureGeometry = false, scan = true): void => {
      if (!scan) {
        for (const input of visuals.keys()) sync(input, measureGeometry);
        return;
      }
      const candidates = new Set<HTMLInputElement>();
      for (const input of root.querySelectorAll(SELECTOR)) {
        if (eligible(input) && input.parentElement) candidates.add(input);
      }
      for (const input of [...visuals.keys()]) if (!candidates.has(input)) removeVisual(input);
      for (const input of candidates) sync(input, measureGeometry);
      // 同步扫描期间自己增删的节点不需要再触发一轮扫描。
      observer?.takeRecords();
    };

    const hasMatchingDescendant = (node: Element): boolean =>
      node.childElementCount > 0 && node.querySelector(SELECTOR) !== null;

    let timer: number | undefined;
    let pendingMeasure = false;
    let pendingScan = false;
    const scheduleSyncAll = (measureGeometry = false, scan = false): void => {
      pendingScan ||= scan;
      pendingMeasure = pendingMeasure || measureGeometry;
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        const measureNow = pendingMeasure;
        pendingMeasure = false;
        const scanNow = pendingScan;
        pendingScan = false;
        syncAll(measureNow, scanNow);
      }, 0);
    };

    disposables.add(addDisposableListener(window, 'resize', () => scheduleSyncAll(true)));
    observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes') {
          const target = record.target;
          if (target instanceof HTMLInputElement && (target.matches(SELECTOR) || visuals.has(target))) {
            return scheduleSyncAll(true, true);
          }
          continue;
        }
        const target = record.target;
        if (target instanceof Element) {
          for (const [input, visual] of visuals) {
            if (visual.parent === target && visual.span.previousElementSibling !== input) {
              return scheduleSyncAll(false, true);
            }
          }
        }
        for (const node of record.removedNodes) {
          if (!(node instanceof Element)) continue;
          if (
            node.matches(DECORATION) ||
            (node instanceof HTMLInputElement && visuals.has(node)) ||
            hasMatchingDescendant(node)
          )
            return scheduleSyncAll(false, true);
        }
        for (const node of record.addedNodes) {
          if (node instanceof Element && (node.matches(SELECTOR) || hasMatchingDescendant(node))) {
            return scheduleSyncAll(false, true);
          }
        }
      }
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'type'],
    });
    disposables.add(
      toDisposable(() => {
        observer?.disconnect();
        resizeObserver?.disconnect();
        if (timer !== undefined) window.clearTimeout(timer);
        for (const input of [...visuals.keys()]) removeVisual(input);
      })
    );

    // 热重载时先清理本插件遗留的视觉节点，避免新旧实例并存。
    for (const orphan of root.querySelectorAll(DECORATION)) orphan.remove();
    syncAll();
  },
};
