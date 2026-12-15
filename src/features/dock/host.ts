import { addDisposableListener } from '../../dom';
import { toDisposable, type DisposableStore } from '../../lifecycle';
import { captureDock, RAIL_VARS, syncRail, type DockSnapshot } from './geometry';
import { animatePin, animateVisibility, stopDock } from './transition';

const DOCKS = { Left: 'leftDock', Right: 'rightDock', Bottom: 'bottomDock' } as const;
type Position = keyof typeof DOCKS;
type Action = 'togglePin' | 'setResponsiveFloating' | 'showDock' | 'hideDock' | 'toggleModel' | 'applyFloatingState';
type Dock = {
  layout?: { element?: HTMLElement };
  hasActive?: () => boolean;
} & Partial<Record<Action, (...args: unknown[]) => unknown>>;

/**
 * 宿主把「已收起」只表达成 opacity: 0 + 内联 translateX 屏幕外，后者被样式表的
 * !important 压掉后，透明面板会停在图标条旁边挡住编辑区。加载和每次交互前按
 * 当前状态补一次。
 */
function syncHiddenState(el: HTMLElement, position: string): void {
  /* 只在值真的不对时才写 style：这是 pointerdown 的热路径，每次点任何东西都会跑，
     无谓的样式写入会让随后打开的弹窗多付一次样式重算。 */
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

function bindDock(dock: Dock, el: HTMLElement, position: Position) {
  let snapshot: DockSnapshot | undefined;
  let pinning = false;
  const pointerEvents = el.style.pointerEvents;
  const restores: (() => void)[] = [];
  const capture = (resizing = false) => {
    // 拖拽已实时更新尺寸，松手后的 hideDock 可能直接返回，不能用拖前尺寸判断开合。
    snapshot = resizing ? undefined : captureDock(el, position);
  };
  const patch = (name: Action, run: (call: () => void) => void) => {
    const original = dock[name];
    if (typeof original !== 'function') return;
    const own = Object.hasOwn(dock, name);
    const wrapped = function (this: Dock, ...args: unknown[]) {
      let result: unknown;
      run(() => {
        result = original.apply(this, args);
      });
      return result;
    };
    dock[name] = wrapped;
    restores.push(() => {
      if (dock[name] !== wrapped) return;
      if (own) dock[name] = original;
      else delete dock[name];
    });
  };
  const pin = (call: () => void) => {
    // 宿主切固定时会嵌套调用 showDock，响应式自动浮动也会经过 applyFloatingState，
    // 整次切换只能有一条动画接管临时样式。
    pinning = true;
    snapshot = undefined;
    try {
      animatePin(el, position, call, () => empty(dock, el));
    } finally {
      pinning = false;
    }
  };
  patch('togglePin', pin);
  // 左右分屏等空间不足时宿主会自动把一侧侧窗转为浮动，它同样走固定/浮动的补间。
  patch('setResponsiveFloating', pin);
  patch('applyFloatingState', (call) => {
    call();
    hideIfEmpty(dock, el);
  });
  patch('toggleModel', (call) => {
    // 到 showDock 时宿主已经改掉了尺寸。
    capture();
    call();
  });
  for (const name of ['showDock', 'hideDock'] as const) {
    patch(name, (call) => {
      const before = snapshot;
      snapshot = undefined;
      if (pinning) call();
      else animateVisibility(el, position, name === 'showDock', call, before);
    });
  }
  syncHiddenState(el, position);
  return {
    dock,
    el,
    capture,
    dispose() {
      for (const restore of restores) restore();
      stopDock(el);
      el.style.pointerEvents = pointerEvents;
    },
  };
}

export function watchDocks(disposables: DisposableStore): void {
  const active = new Map<Position, ReturnType<typeof bindDock>>();
  // 布局恢复或重建可以复用 element，也可以复用宿主对象。任意一个变化都要解绑旧实例。
  const refresh = (event?: Event) => {
    const layout = window.siyuan?.layout as unknown as Record<string, Dock> | undefined;
    const pointerDown = event?.type === 'pointerdown';
    const resizing =
      pointerDown && event.target instanceof Element && !!event.target.closest('.layout__resize, .layout__dockresize');
    for (const position of Object.keys(DOCKS) as Position[]) {
      const dock = layout?.[DOCKS[position]];
      const el = dock?.layout?.element;
      const previous = active.get(position);
      if (dock !== previous?.dock || el !== previous?.el) {
        previous?.dispose();
        if (dock && el) active.set(position, bindDock(dock, el, position));
        else active.delete(position);
      }
      if (pointerDown) active.get(position)?.capture(resizing);
    }
  };
  refresh();
  for (const event of ['pointerdown', 'keydown']) {
    disposables.add(addDisposableListener(document, event, refresh, { capture: true, passive: true }));
  }
  disposables.add(
    toDisposable(() => {
      for (const binding of active.values()) binding.dispose();
      for (const name of Object.values(RAIL_VARS)) document.documentElement.style.removeProperty(name);
    })
  );
}
