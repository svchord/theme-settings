import { ownedStyles } from '../dom';
import { toDomChanges, watchMutations } from '../dom-mutation';
import { cancelDomSync, DOM_SYNC_PRIORITY, scheduleDomSync } from '../dom-sync';
import { insertStyle, toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';

const SELECTOR = '.b3-switch';
const ENHANCED_CLASS = 'theme-switch--enhanced';
const VISUAL_CLASS = 'theme-switch';
const DECORATION = 'span.theme-switch[data-switch-owner]';
const SVG_NS = 'http://www.w3.org/2000/svg';
const CHECK_PATH = 'M6.3667 12L2.5667 8.2L3.5167 7.25L6.3667 10.1L12.4833 3.9833L13.4333 4.9333L6.3667 12Z';

/* 双 :root 提升特异性；absolute 使包含块落在父级内以保留滚动容器原生裁剪，几何由 CSS Anchor 跟随。 */
const STYLE_TEXT = `
:root:root .b3-switch.theme-switch--enhanced + .theme-switch[data-switch-owner] {
  position: absolute;
  margin: 0;
  top: anchor(top);
  left: anchor(left);
  width: anchor-size(width);
  height: anchor-size(height);
}`;

let anchorSeq = 0;

interface Visual {
  span: HTMLSpanElement;
  parent: HTMLElement;
  inputStyles: ReturnType<typeof ownedStyles>;
}

interface ParentState {
  owners: Set<HTMLInputElement>;
  styles: ReturnType<typeof ownedStyles>;
}

export const switchFeature: ThemeFeature = {
  id: 'switch',
  mount({ root, disposables }) {
    if (typeof CSS === 'undefined' || !CSS.supports?.('anchor-name: --a') || !CSS.supports?.('position-anchor: --a')) {
      return;
    }

    disposables.add(insertStyle('theme-switch-anchor', STYLE_TEXT));
    const visuals = new Map<HTMLInputElement, Visual>();
    const parentStates = new Map<HTMLElement, ParentState>();
    const syncKey = {};
    let disposed = false;

    const eligible = (element: Element): element is HTMLInputElement =>
      element instanceof HTMLInputElement && element.type === 'checkbox' && element.matches(SELECTOR);

    const retainParent = (parent: HTMLElement, input: HTMLInputElement): void => {
      let state = parentStates.get(parent);
      if (!state) {
        const styles = ownedStyles(parent.style);
        // 只为 absolute 视觉层建立包含块以落在滚动容器内，已非 static 的父级不碰。
        if (getComputedStyle(parent).position === 'static') styles.write('position', 'relative');
        state = { owners: new Set(), styles };
        parentStates.set(parent, state);
      }
      state.owners.add(input);
    };

    const releaseParent = (parent: HTMLElement, input: HTMLInputElement): void => {
      const state = parentStates.get(parent);
      if (!state) return;
      state.owners.delete(input);
      if (state.owners.size > 0) return;
      parentStates.delete(parent);
      state.styles.restore();
    };

    const removeVisual = (input: HTMLInputElement): void => {
      const visual = visuals.get(input);
      if (!visual) return;
      visuals.delete(input);
      input.classList.remove(ENHANCED_CLASS);
      visual.inputStyles.restore();
      visual.span.remove();
      releaseParent(visual.parent, input);
    };

    const placeVisual = (input: HTMLInputElement, span: HTMLSpanElement): void => {
      if (span.parentElement === input.parentElement && span.previousElementSibling === input) return;
      input.after(span);
    };

    const createVisual = (input: HTMLInputElement): Visual => {
      const parent = input.parentElement!;
      const name = `--ts-switch-${++anchorSeq}`;
      const inputStyles = ownedStyles(input.style);
      inputStyles.write('anchor-name', name);
      const span = document.createElement('span');
      span.className = VISUAL_CLASS;
      span.setAttribute('aria-hidden', 'true');
      span.dataset.switchOwner = '';
      span.style.position = 'absolute';
      span.style.pointerEvents = 'none';
      span.style.zIndex = '1';
      span.style.setProperty('position-anchor', name);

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
      retainParent(parent, input);
      input.after(span);
      return { span, parent, inputStyles };
    };

    const sync = (input: HTMLInputElement): void => {
      const parent = input.parentElement;
      if (!parent || !eligible(input) || !root.contains(input)) {
        removeVisual(input);
        return;
      }
      const visual = visuals.get(input);
      if (!visual) {
        visuals.set(input, createVisual(input));
      } else if (visual.parent !== parent) {
        releaseParent(visual.parent, input);
        visual.parent = parent;
        retainParent(parent, input);
        placeVisual(input, visual.span);
      } else if (visual.span.previousElementSibling !== input || visual.span.parentElement !== parent) {
        placeVisual(input, visual.span);
      }
      // 专属视觉节点就绪后才隐藏宿主原生开关，避免异常时只剩空白。
      if (!input.classList.contains(ENHANCED_CLASS)) input.classList.add(ENHANCED_CLASS);
    };

    const syncAll = (): void => {
      const candidates = new Set<HTMLInputElement>();
      for (const input of root.querySelectorAll(SELECTOR)) {
        if (eligible(input) && input.parentElement) candidates.add(input);
      }
      for (const input of [...visuals.keys()]) if (!candidates.has(input)) removeVisual(input);
      for (const input of candidates) sync(input);
    };

    const scheduleSync = (): void => {
      if (disposed) return;
      scheduleDomSync(syncKey, DOM_SYNC_PRIORITY.ENHANCE, () => {
        if (!disposed) syncAll();
      });
    };

    // 已跟踪 input 只在失格/离根/父级或 span 相邻错位/隐藏类缺失时需同步；未跟踪 input 只在合格且在 root 时需同步。
    // 自身插 span / 写 anchor-name / 加隐藏类后契约已成立，不会自触发第二轮全根扫描。
    const needsSync = (el: Element): boolean => {
      if (!(el instanceof HTMLInputElement)) return false;
      const visual = visuals.get(el);
      if (!visual) return eligible(el) && root.contains(el);
      return (
        !eligible(el) ||
        !root.contains(el) ||
        visual.parent !== el.parentElement ||
        el.nextElementSibling !== visual.span ||
        visual.span.parentElement !== el.parentElement ||
        !el.classList.contains(ENHANCED_CLASS)
      );
    };

    const watch = watchMutations({
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class', 'type'],
      // 用标签名而非 .b3-switch：宿主摘掉 b3-switch 类的那条记录也必须能收到以清理视觉层。
      targetFilter: 'input',
      onRecords(records) {
        const changes = toDomChanges(records);
        for (const node of changes.added) {
          if (needsSync(node)) {
            scheduleSync();
            return;
          }
          for (const el of node.querySelectorAll(SELECTOR)) {
            if (needsSync(el)) {
              scheduleSync();
              return;
            }
          }
        }
        for (const target of changes.targets) {
          if (needsSync(target)) {
            scheduleSync();
            return;
          }
        }
        // 只审查发生 childList 变动的父级持有者，纯无关新增不遍历所有已挂载开关。
        for (const parent of changes.parents) {
          const state = parent instanceof HTMLElement ? parentStates.get(parent) : undefined;
          if (!state) continue;
          for (const input of state.owners) {
            if (needsSync(input)) {
              scheduleSync();
              return;
            }
          }
        }
        // 整棵祖先子树被摘除或清空时，其直接父级未必在 parentStates 中，移除批次兜底核对已跟踪 input 作用域。
        if (changes.removed.length) {
          for (const input of visuals.keys()) {
            if (needsSync(input)) {
              scheduleSync();
              return;
            }
          }
        }
      },
    });
    watch.observe(root);

    disposables.add(
      toDisposable(() => {
        disposed = true;
        cancelDomSync(syncKey);
        watch.dispose();
        for (const input of [...visuals.keys()]) removeVisual(input);
      })
    );

    // 热重载时先清理本插件遗留的视觉节点，避免新旧实例并存。
    for (const orphan of root.querySelectorAll(DECORATION)) orphan.remove();
    syncAll();
  },
};
