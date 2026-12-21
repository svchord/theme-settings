import { addDisposableListener } from '../../dom';
import { toDisposable, type DisposableStore } from '../../lifecycle';
import {
  captureDock,
  centerOf,
  currentTabPad,
  RAIL_VARS,
  sizeProperty,
  syncRail,
  tabPadHost,
  tabPadSlot,
  targetTabPad,
  visiblePanels,
  type DockSnapshot,
} from './geometry';
import { animatePin, animateVisibility, captureDockInterruption, isDockAnimating, stopDock } from './transition';

const DOCKS = { Left: 'leftDock', Right: 'rightDock', Bottom: 'bottomDock' } as const;
const POSITIONS = ['Left', 'Right', 'Bottom'] as const;
type Position = (typeof POSITIONS)[number];
type Dock = {
  layout?: { element?: HTMLElement };
  hasActive?: () => boolean;
};

/**
 * 宿主把「已收起」只表达成 opacity: 0 + 内联 translateX 屏幕外，后者被样式表的
 * !important 压掉后，透明面板会停在图标条旁边挡住编辑区。加载和状态变化后按
 * 当前状态补一次。
 */
function syncHiddenState(el: HTMLElement, position: string): void {
  if (!el.classList.contains('layout--float')) {
    if (el.style.pointerEvents) el.style.removeProperty('pointer-events');
    return;
  }
  const next = el.style.opacity === '0' ? 'none' : '';
  if (el.style.pointerEvents !== next) el.style.pointerEvents = next;
  syncRail(position);
}

function empty(dock: Dock, el: HTMLElement): boolean {
  return !dock.hasActive?.() && !el.querySelector(':scope > .fn__flex-1:not(.fn__none)');
}

function hideIfEmpty(dock: Dock, el: HTMLElement): void {
  if (!el.classList.contains('layout--float')) return;
  if (!empty(dock, el)) return;
  if (el.style.opacity === '0' && el.style.pointerEvents === 'none') return;

  // 宿主会清除 opacity，并将浮层直接移出屏幕。插件接管位移后，空面板需要立即隐藏。
  const saved = el.style.transition;
  el.style.transition = 'none';
  el.style.opacity = '0';
  el.style.pointerEvents = 'none';
  void getComputedStyle(el).opacity;
  el.style.transition = saved;
}

interface Binding {
  dock: Dock;
  el: HTMLElement;
  position: Position;
  baseline: DockSnapshot;
  hostTransition: string;
  pointerEvents: string;
  elObserver: MutationObserver;
  childObserver: MutationObserver;
  padTarget: HTMLElement | null;
  children: Set<Element>;
  syncChildren(): void;
  syncPadObserver(): void;
  dispose(): void;
}

function createBinding(dock: Dock, el: HTMLElement, position: Position, schedule: () => void): Binding {
  const children = new Set<Element>();
  const elObserver = new MutationObserver((records) => {
    if (records.some((record) => record.type === 'childList' && record.target === el)) binding.syncChildren();
    schedule();
  });
  const childObserver = new MutationObserver(schedule);
  const binding: Binding = {
    dock,
    el,
    position,
    baseline: captureDock(el, position),
    hostTransition: el.style.transition === 'none' ? '' : el.style.transition,
    pointerEvents: el.style.pointerEvents,
    elObserver,
    childObserver,
    padTarget: null,
    children,
    syncChildren() {
      childObserver.disconnect();
      children.clear();
      for (const child of Array.from(el.children)) {
        childObserver.observe(child, { attributes: true, attributeFilter: ['class'] });
        children.add(child);
      }
    },
    syncPadObserver() {
      const host = tabPadHost(el, position);
      const target = host ? (tabPadSlot(host, position)?.el ?? null) : null;
      if (target === binding.padTarget) return;
      elObserver.disconnect();
      binding.padTarget = target;
      elObserver.observe(el, { attributes: true, attributeFilter: ['class', 'style'], childList: true });
      if (target) elObserver.observe(target, { attributes: true, attributeFilter: ['style'] });
    },
    dispose() {
      elObserver.disconnect();
      childObserver.disconnect();
      children.clear();
      stopDock(el);
      el.classList.remove('layout__dock--resizing', 'layout__dock--pinning');
      delete el.dataset.tsDockFreeze;
      el.style.removeProperty('--ts-dock-panel-size');
      el.style.transition = binding.hostTransition;
      el.style.pointerEvents = binding.pointerEvents;
    },
  };
  elObserver.observe(el, { attributes: true, attributeFilter: ['class', 'style'], childList: true });
  binding.syncChildren();
  binding.syncPadObserver();
  binding.baseline = captureDock(el, position);
  syncHiddenState(el, position);
  return binding;
}

function snapshotChanged(binding: Binding): boolean {
  const { el, position, baseline } = binding;
  if (el.style[sizeProperty(position)] !== baseline.size) return true;
  if (el.classList.contains('layout--float') !== baseline.float) return true;
  if (el.style.opacity !== baseline.opacity) return true;
  const panels = visiblePanels(el);
  if (panels.length !== baseline.panels.length) return true;
  return panels.some((panel, index) => panel !== baseline.panels[index]);
}

export function watchDocks(disposables: DisposableStore): void {
  const active = new Map<Position, Binding>();
  let disposed = false;
  let scheduled = false;
  let resizing = false;

  let flush: () => void;

  const schedule = (): void => {
    if (disposed || scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (!disposed) flush();
    });
  };

  const resizeObserver =
    typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(() => {
          if (!resizing) schedule();
        });

  const refresh = (): void => {
    const layout = window.siyuan?.layout as unknown as Record<string, Dock> | undefined;
    for (const position of POSITIONS) {
      const dock = layout?.[DOCKS[position]];
      const el = dock?.layout?.element;
      const previous = active.get(position);
      if (!dock || !el) {
        if (previous) {
          resizeObserver?.unobserve(previous.el);
          previous.dispose();
          active.delete(position);
        }
        continue;
      }
      if (previous?.el === el) {
        previous.dock = dock;
        continue;
      }
      if (previous) {
        resizeObserver?.unobserve(previous.el);
        previous.dispose();
      }
      const binding = createBinding(dock, el, position, schedule);
      active.set(position, binding);
      resizeObserver?.observe(el);
    }
  };

  flush = (): void => {
    refresh();
    for (const position of POSITIONS) {
      const binding = active.get(position);
      if (!binding) continue;
      binding.syncPadObserver();
      if (resizing) continue;
      if (!snapshotChanged(binding)) {
        /* 宿主在稳定期单独改 padding 时只刷新起点，不触发 dock 动画。
           正在动画时页签 padding 可能仍是 WAAPI 的中间值，不能写回基线。 */
        if (!isDockAnimating(binding.el)) {
          const livePad = currentTabPad(binding.el, position);
          if (Math.abs(livePad - binding.baseline.tabPad) >= 0.5) binding.baseline.tabPad = livePad;
        }
        continue;
      }

      const { dock, el } = binding;
      const interruption = captureDockInterruption(el, position);
      if (interruption) {
        const center = centerOf(el);
        const baseCenter = binding.baseline.center;
        const baseMargins = binding.baseline.centerMargins;
        if (center && baseCenter && baseMargins) {
          const cs = getComputedStyle(center);
          const margins = {
            top: Number.parseFloat(cs.marginTop) || 0,
            right: Number.parseFloat(cs.marginRight) || 0,
            bottom: Number.parseFloat(cs.marginBottom) || 0,
            left: Number.parseFloat(cs.marginLeft) || 0,
          };
          const left = baseCenter.left + (margins.left - baseMargins.left);
          const top = baseCenter.top + (margins.top - baseMargins.top);
          const width = Math.max(
            0,
            baseCenter.width - (margins.left - baseMargins.left) - (margins.right - baseMargins.right)
          );
          const height = Math.max(
            0,
            baseCenter.height - (margins.top - baseMargins.top) - (margins.bottom - baseMargins.bottom)
          );
          interruption.center = new DOMRect(left, top, width, height);
        }
        stopDock(el);
      }

      const inlineTransition = el.style.transition;
      if (inlineTransition !== 'none' && inlineTransition !== binding.hostTransition) {
        binding.hostTransition = inlineTransition;
      }
      el.style.transition = 'none';
      const after = captureDock(el, position);
      after.transition = binding.hostTransition;
      const before = binding.baseline;
      const liveTabPad = currentTabPad(el, position);
      const finalSize = after.float ? 0 : Number.parseFloat(el.style[sizeProperty(position)]) || 0;
      const targetPad = targetTabPad(el, position, finalSize);
      const previousSize = before.float ? 0 : before.sizeValue;
      const previousTargetPad = targetTabPad(el, position, previousSize);
      /* 宿主可能在同一次切换里同步写页签 padding：
         - 固定/浮动切换会直接写成新状态终值；
         - 插件图标从顶栏移走会先按旧尺寸（dock 仍收起）改写 padding，
           然后才展开 dock。
         这些都属于本次过渡的同步段，起点要沿用上一稳定帧基线，否则页签
         会在动画起播前跳一下。稳定期宿主无关改写则仍应读取实时值。 */
      const matchesPad = (pad: { value: number } | null) =>
        pad != null && Math.abs(liveTabPad - pad.value) < 0.5 && Math.abs(before.tabPad - pad.value) >= 0.5;
      const hostWroteTransitionPad = matchesPad(targetPad) || matchesPad(previousTargetPad);
      before.tabPad = interruption?.tabPad ?? (hostWroteTransitionPad ? before.tabPad : liveTabPad);

      const pinChanged = before.float !== after.float;
      const visibilityChanged = before.visible !== after.visible;
      const sizingChanged = !after.float && Math.abs(after.sizeValue - before.sizeValue) >= 1;
      if (!pinChanged && !visibilityChanged && !sizingChanged) {
        // 同尺寸的面板/tab 切换：只刷新基线，不播动画。
        binding.baseline = after;
        el.style.transition = binding.hostTransition;
        continue;
      }

      binding.baseline = after;
      if (pinChanged) {
        if (after.float && empty(dock, el)) {
          hideIfEmpty(dock, el);
          after.opacity = el.style.opacity;
          after.visible = false;
        }
        animatePin(el, position, before, after, interruption);
      } else {
        animateVisibility(el, position, before, after, interruption);
      }
    }
  };

  const releaseResize = (): void => {
    if (!resizing) return;
    resizing = false;
    for (const binding of active.values()) {
      if (!binding.el.isConnected) continue;
      binding.baseline = captureDock(binding.el, binding.position);
    }
  };

  const onPointerDown = (event: Event): void => {
    const target = event.target instanceof Element ? event.target : null;
    const divider = target?.closest('.layout__resize, .layout__dockresize') ?? null;
    refresh();
    if (!divider) return;
    resizing = true;
    for (const binding of active.values()) {
      if (isDockAnimating(binding.el)) stopDock(binding.el);
    }
  };

  const onPointerUp = (): void => {
    if (!resizing) return;
    // 捕获阶段先跑，让宿主的 pointerup/拖拽收尾先写完最终尺寸。
    queueMicrotask(releaseResize);
  };

  const onKeyDown = (): void => {
    refresh();
  };

  refresh();

  // 布局重建可能替换 #layouts 或其中的 dock 容器；只观察直接子节点，避免
  // 进入编辑器/日历面板的深层 DOM 变更。
  const rootObserver = new MutationObserver((records) => {
    if (!records.some((record) => record.type === 'childList')) return;
    observeRoots();
    refresh();
    schedule();
  });
  const roots = new Set<Element>();
  const observeRoot = (target: Element | null): void => {
    if (!target || roots.has(target)) return;
    rootObserver.observe(target, { childList: true });
    roots.add(target);
  };
  const observeRoots = (): void => {
    observeRoot(document.body);
    const layouts = document.getElementById('layouts');
    if (!layouts) return;
    observeRoot(layouts);
    for (const child of Array.from(layouts.children)) observeRoot(child);
  };
  observeRoots();

  disposables.add(addDisposableListener(document, 'pointerdown', onPointerDown, { capture: true, passive: true }));
  disposables.add(addDisposableListener(document, 'pointerup', onPointerUp, { capture: true, passive: true }));
  disposables.add(addDisposableListener(document, 'pointercancel', onPointerUp, { capture: true, passive: true }));
  disposables.add(addDisposableListener(document, 'keydown', onKeyDown, { capture: true, passive: true }));

  disposables.add(
    toDisposable(() => {
      disposed = true;
      rootObserver.disconnect();
      resizeObserver?.disconnect();
      for (const binding of active.values()) binding.dispose();
      active.clear();
      for (const name of Object.values(RAIL_VARS)) document.documentElement.style.removeProperty(name);
    })
  );
}
