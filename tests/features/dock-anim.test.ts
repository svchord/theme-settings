import { afterEach, expect, it, vi } from 'vitest';
import { animateVisibility, stopDock } from '@/features/dock/transition';
import { springs } from '@/features/motion';
import { dockAnimFeature } from '@/features/dock-anim';
import { DisposableStore } from '@/lifecycle';

const disposables = new DisposableStore();

afterEach(() => {
  disposables.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

function mountDock() {
  const el = document.createElement('div');
  document.body.append(el);
  el.style.cssText = 'width: 400px; --ts-layout-duration: .4s; --ts-layout-easing: linear';
  const animate = vi.fn(() => ({ playState: 'running', cancel: vi.fn() }));
  Object.defineProperty(el, 'animate', { value: animate });
  const dock = {
    position: 'Left',
    layout: { element: el },
    hideDock() {
      el.style.width = '0px';
    },
    showDock() {
      el.style.width = '400px';
    },
  };
  vi.stubGlobal('siyuan', { layout: { leftDock: dock } });
  dockAnimFeature.mount({
    root: document.documentElement,
    options: {},
    disposables,
  });
  return { el, dock, animate };
}

interface ResponsiveDockState {
  floating: boolean;
  fixed: DOMRect;
  floatingRect: DOMRect;
}

interface MockDock {
  position: 'Left' | 'Right';
  layout: { element: HTMLElement };
  pin: boolean;
  responsiveFloating: boolean;
  hasActive: () => boolean;
  isFloating: () => boolean;
  hideDock: (immediate?: boolean, size?: number) => void;
  showDock: (immediate?: boolean) => void;
  applyFloatingState: (animate?: boolean, size?: number) => void;
  setResponsiveFloating: (floating: boolean, size?: number) => boolean;
}

function makeRect(x: number, y: number, width: number, height: number): DOMRect {
  return new DOMRect(x, y, width, height);
}

function mountResponsive(options: { leftFloating?: boolean; rightFloating?: boolean } = {}) {
  const { leftFloating = false, rightFloating = true } = options;
  const layout = document.createElement('div');
  layout.className = 'layout';
  const leftEl = document.createElement('div');
  leftEl.className = 'fn__flex-column layout__dockl';
  leftEl.style.cssText = 'width:351px;height:926px;--ts-layout-duration:.4s;--ts-layout-easing:linear';
  const center = document.createElement('div');
  center.className = 'layout__center';
  const rightEl = document.createElement('div');
  rightEl.className = 'fn__flex-column layout__dockr';
  rightEl.style.cssText = 'width:320px;height:926px;--ts-layout-duration:.4s;--ts-layout-easing:linear';
  layout.append(leftEl, center, rightEl);
  document.body.append(layout);

  const state: { left: ResponsiveDockState; right: ResponsiveDockState } = {
    left: { floating: leftFloating, fixed: makeRect(44, 42, 351, 926), floatingRect: makeRect(44, 112, 351, 806) },
    right: {
      floating: rightFloating,
      fixed: makeRect(1236, 42, 320, 926),
      floatingRect: makeRect(1236, 112, 320, 806),
    },
  };
  const control = { centerRect: (): DOMRect => makeRect(397, 0, 1159, 968) };
  const leftAnimate = vi.fn(() => ({ playState: 'running', cancel: vi.fn() }));
  const rightAnimate = vi.fn(() => ({ playState: 'running', cancel: vi.fn() }));
  const centerAnimate = vi.fn(() => ({ playState: 'running', cancel: vi.fn() }));
  Object.defineProperty(leftEl, 'animate', { value: leftAnimate });
  Object.defineProperty(rightEl, 'animate', { value: rightAnimate });
  Object.defineProperty(center, 'animate', { value: centerAnimate });

  const syncEl = (el: HTMLElement, side: ResponsiveDockState) => {
    el.classList.toggle('layout--float', side.floating);
    el.style.position = side.floating ? 'fixed' : '';
    el.style.height = `${(side.floating ? side.floatingRect : side.fixed).height}px`;
  };
  syncEl(leftEl, state.left);
  syncEl(rightEl, state.right);
  vi.spyOn(leftEl, 'getBoundingClientRect').mockImplementation(() =>
    state.left.floating ? state.left.floatingRect : state.left.fixed
  );
  vi.spyOn(rightEl, 'getBoundingClientRect').mockImplementation(() =>
    state.right.floating ? state.right.floatingRect : state.right.fixed
  );
  vi.spyOn(center, 'getBoundingClientRect').mockImplementation(() => control.centerRect());

  const makeDock = (el: HTMLElement, position: 'Left' | 'Right', side: ResponsiveDockState): MockDock => {
    const dock: MockDock = {
      position,
      layout: { element: el },
      pin: true,
      responsiveFloating: side.floating,
      hasActive: () => true,
      isFloating: () => dock.responsiveFloating,
      hideDock: vi.fn(),
      showDock: vi.fn(),
      applyFloatingState: vi.fn(() => {
        if (dock.isFloating()) dock.hideDock(true);
        side.floating = dock.isFloating();
        syncEl(el, side);
      }),
      setResponsiveFloating(floating: boolean, _size?: number) {
        const next = floating && dock.pin;
        if (dock.responsiveFloating === next) return false;
        dock.responsiveFloating = next;
        dock.applyFloatingState(false);
        return true;
      },
    };
    return dock;
  };
  const left = makeDock(leftEl, 'Left', state.left);
  const right = makeDock(rightEl, 'Right', state.right);
  vi.stubGlobal('siyuan', { layout: { leftDock: left, rightDock: right } });
  dockAnimFeature.mount({ root: document.documentElement, options: {}, disposables });
  return { left, right, leftEl, rightEl, center, leftAnimate, rightAnimate, centerAnimate, state, control };
}

it('固定侧窗优先使用布局时序', () => {
  const { el, dock, animate } = mountDock();
  el.style.setProperty('--ts-dock-resize-duration', '90ms');
  el.style.setProperty('--ts-dock-resize-easing', 'ease-in');
  dock.hideDock();
  expect(animate).toHaveBeenCalledWith([{ width: '400px' }, { width: '0px' }], {
    duration: 400,
    easing: 'linear',
  });
});

it('没有主题布局变量时，固定态尺寸补间回落到无过冲的 layout-spatial', () => {
  const el = document.createElement('div');
  document.body.append(el);
  el.style.cssText = 'width: 400px';
  const animate = vi.fn(() => ({ playState: 'running', cancel: vi.fn() }));
  Object.defineProperty(el, 'animate', { value: animate });
  const dock = {
    position: 'Left',
    layout: { element: el },
    hideDock() {
      el.style.width = '0px';
    },
    showDock() {
      el.style.width = '400px';
    },
  };
  vi.stubGlobal('siyuan', { layout: { leftDock: dock } });
  dockAnimFeature.mount({ root: document.documentElement, options: {}, disposables });
  dock.hideDock();
  expect(animate).toHaveBeenCalledWith(
    [{ width: '400px' }, { width: '0px' }],
    expect.objectContaining(springs['layout-spatial'])
  );
});

it.each([true, false])('零时长或减少动态时同步清理侧窗，reduce=%s', (reduce) => {
  vi.stubGlobal('matchMedia', () => ({ matches: reduce }));
  const { el, dock, animate } = mountDock();
  if (!reduce) el.style.setProperty('--ts-layout-duration', '0ms');
  el.style.transition = 'width 80ms linear';
  dock.hideDock();
  expect(el.style.width).toBe('0px');
  dock.showDock();
  expect(el.style.width).toBe('400px');
  expect(animate).not.toHaveBeenCalled();
  expect(el.classList.contains('layout__dock--resizing')).toBe(false);
  expect(el.hasAttribute('data-ts-dock-freeze')).toBe(false);
  expect(el.style.transition).toBe('width 80ms linear');
});

it('拖动分割线后宿主空调用 hideDock 不会重播尺寸动画或禁用面板', () => {
  const { left, leftEl, leftAnimate } = mountResponsive();
  const divider = document.createElement('div');
  divider.className = 'layout__resize layout__resize--lr';
  leftEl.after(divider);

  document.dispatchEvent(new Event('pointerdown'));
  divider.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  leftEl.style.width = '408px';
  left.hideDock();

  expect(leftAnimate).not.toHaveBeenCalled();
  expect(leftEl.style.pointerEvents).toBe('');
  expect(leftEl.classList.contains('layout__dock--resizing')).toBe(false);
});

it('连续反向时从当前宽度续播，时长与圆角的 CSS 反向过渡成比例', () => {
  const { el, dock, animate } = mountDock();
  const realStyle = window.getComputedStyle.bind(window);
  let width = '400px';
  vi.spyOn(window, 'getComputedStyle').mockImplementation((node) => {
    const style = realStyle(node);
    if (node === el) style.width = width;
    return style;
  });
  dock.hideDock();
  width = '250px';
  dock.showDock();
  expect(animate).toHaveBeenLastCalledWith([{ width: '250px' }, { width: '400px' }], {
    duration: 150,
    easing: 'linear',
  });
  width = '320px';
  dock.hideDock();
  expect(animate).toHaveBeenLastCalledWith([{ width: '320px' }, { width: '0px' }], { duration: 320, easing: 'linear' });
});

it('卸载时解除侧窗裁切、冻结和过渡锁，重挂载后再次捕获快照', () => {
  const { el, dock, animate } = mountDock();
  el.style.transition = 'width 80ms linear';
  const panel = document.createElement('div');
  panel.className = 'fn__flex-1';
  el.append(panel);
  vi.spyOn(panel, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 250));
  document.dispatchEvent(new Event('pointerdown'));
  panel.classList.add('fn__none');
  dock.hideDock();
  expect(panel.classList.contains('layout__dock-panel--kept')).toBe(true);
  expect(el.dataset.tsDockFreeze).toBe('width');
  expect(el.style.transition).toBe('none');
  disposables.clear();
  expect(animate.mock.results[0].value.cancel).toHaveBeenCalledOnce();
  expect(el.style.transition).toBe('width 80ms linear');
  expect(el.style.pointerEvents).toBe('');
  expect(el.dataset.tsDockFreeze).toBeUndefined();
  expect(el.style.getPropertyValue('--ts-dock-panel-size')).toBe('');
  expect(el.classList.contains('layout__dock--resizing')).toBe(false);
  expect(panel.classList.contains('layout__dock-panel--kept')).toBe(false);
  dock.showDock();
  panel.classList.remove('fn__none');
  dockAnimFeature.mount({ root: document.documentElement, options: {}, disposables });
  document.dispatchEvent(new Event('pointerdown'));
  panel.classList.add('fn__none');
  dock.hideDock();
  expect(panel.classList.contains('layout__dock-panel--kept')).toBe(true);
});

it('替换侧窗实例即使复用同一 DOM 也会解除旧补丁', () => {
  const { el, dock, animate } = mountDock();
  const stale = dock.hideDock;
  const original = () => {
    el.style.width = '0px';
  };
  const next = { layout: { element: el }, hideDock: original };
  vi.stubGlobal('siyuan', { layout: { leftDock: next } });
  document.dispatchEvent(new Event('keydown'));
  expect(dock.hideDock).not.toBe(stale);
  expect(next.hideDock).not.toBe(original);
  next.hideDock();
  expect(animate).toHaveBeenCalledOnce();
  disposables.clear();
  expect(next.hideDock).toBe(original);
});

it('快速切固定和浮动时卸载恢复所有临时定位样式', () => {
  const el = document.createElement('div');
  document.body.append(el);
  el.style.cssText = 'position:fixed; width:200px;transition:width 80ms linear';
  const cancel = vi.fn();
  const animate = vi.fn(() => ({ cancel, playState: 'running' }));
  Object.defineProperty(el, 'animate', { value: animate });
  const dock = {
    layout: { element: el },
    togglePin() {
      el.style.position = '';
      el.style.width = '400px';
    },
  };
  vi.stubGlobal('siyuan', { layout: { leftDock: dock } });
  dockAnimFeature.mount({ root: document.documentElement, options: {}, disposables });
  dock.togglePin();
  expect(el.style.position).toBe('relative');
  expect(el.style.zIndex).toBe('10');
  expect(el.classList.contains('layout__dock--pinning')).toBe(true);
  disposables.clear();
  expect(cancel).toHaveBeenCalledOnce();
  expect(el.style.position).toBe('');
  expect(el.style.zIndex).toBe('');
  expect(el.style.transition).toBe('width 80ms linear');
  expect(el.classList.contains('layout__dock--pinning')).toBe(false);
});

it('响应式自动浮动复用固定到浮动的补间', () => {
  const { left, leftEl, centerAnimate, leftAnimate, state, control } = mountResponsive();
  control.centerRect = () => (state.left.floating ? makeRect(44, 0, 1512, 968) : makeRect(397, 0, 1159, 968));

  expect(left.setResponsiveFloating(true, 351)).toBe(true);

  expect(leftEl.classList.contains('layout--float')).toBe(true);
  expect(leftEl.classList.contains('layout__dock--pinning')).toBe(true);
  expect(leftAnimate).toHaveBeenCalledOnce();
  expect(leftAnimate).toHaveBeenCalledWith(
    [
      { height: '926px', top: '42px' },
      { height: '806px', top: '112px' },
    ],
    { duration: 400, easing: 'linear' }
  );
  expect(centerAnimate).toHaveBeenCalledOnce();
  expect(centerAnimate).toHaveBeenCalledWith([{ marginLeft: '353px' }, { marginLeft: '0px' }], {
    duration: 400,
    easing: 'linear',
  });
  leftAnimate.mock.results[0]!.value.onfinish?.({});
  expect(leftEl.classList.contains('layout__dock--pinning')).toBe(false);
});

it('响应式恢复固定时复用浮动到固定的补间', () => {
  const { left, leftEl, centerAnimate, leftAnimate, state, control } = mountResponsive({ leftFloating: true });
  control.centerRect = () => (state.left.floating ? makeRect(44, 0, 1512, 968) : makeRect(397, 0, 1159, 968));

  expect(left.setResponsiveFloating(false, 351)).toBe(true);

  expect(leftEl.classList.contains('layout--float')).toBe(false);
  expect(leftEl.style.position).toBe('relative');
  expect(leftAnimate).toHaveBeenCalledWith(
    [
      { height: '806px', top: '70px' },
      { height: '926px', top: '0px' },
    ],
    { duration: 400, easing: 'linear' }
  );
  expect(centerAnimate).toHaveBeenCalledWith([{ marginLeft: '-353px' }, { marginLeft: '0px' }], {
    duration: 400,
    easing: 'linear',
  });
});

it('固定与浮动连续反向时从同一帧续接侧窗、中心区与页签让位，卸载后恢复定位', () => {
  const { left, leftEl, center, leftAnimate, centerAnimate, state, control } = mountResponsive();
  const drag = document.createElement('div');
  drag.id = 'drag';
  document.body.append(drag);
  vi.spyOn(drag, 'getBoundingClientRect').mockReturnValue(makeRect(144, 0, 100, 32));
  center.innerHTML = '<div><div class="layout-tab-bar"></div></div>';
  const tabs = center.firstElementChild as HTMLElement;
  const tabsAnimate = vi.fn(() => ({ playState: 'running', cancel: vi.fn() }));
  Object.defineProperty(tabs, 'animate', { value: tabsAnimate });
  control.centerRect = () => {
    const x = (state.left.floating ? 44 : 397) + (parseFloat(center.style.marginLeft) || 0);
    return makeRect(x, 0, 1556 - x, 968);
  };
  leftEl.style.transition = 'width 80ms linear';
  // jsdom 没有时间轴，取消时让屏幕上的插值回落到宿主目标值。
  const frame = (top: number, height: number, margin: number, pad: number, duration: number, progress: number) => {
    const side = leftAnimate.mock.results.at(-1)!.value;
    side.effect = { getComputedTiming: () => ({ duration, progress }) };
    const target = state.left.floating ? state.left.floatingRect : state.left.fixed;
    const rect = vi.mocked(leftEl.getBoundingClientRect);
    rect.mockReturnValue(makeRect(44, top, 351, height));
    leftEl.style.height = height + 'px';
    side.cancel.mockImplementation(() => {
      rect.mockImplementation(() => (state.left.floating ? state.left.floatingRect : state.left.fixed));
      leftEl.style.height = target.height + 'px';
    });
    center.style.marginLeft = margin + 'px';
    centerAnimate.mock.results
      .at(-1)!
      .value.cancel.mockImplementation(() => center.style.removeProperty('margin-left'));
    tabs.style.paddingLeft = pad + 'px';
    tabsAnimate.mock.results.at(-1)!.value.cancel.mockImplementation(() => tabs.style.removeProperty('padding-left'));
  };

  left.setResponsiveFloating(true);
  frame(59.5, 896, 264.75, 36, 400, 0.25);
  left.setResponsiveFloating(false);
  expect(leftAnimate).toHaveBeenLastCalledWith(
    [
      { height: '896px', top: '17.5px' },
      { height: '926px', top: '0px' },
    ],
    { duration: 100, easing: 'linear' }
  );
  expect(centerAnimate).toHaveBeenLastCalledWith([{ marginLeft: '-88.25px' }, { marginLeft: '0px' }], {
    duration: 100,
    easing: 'linear',
  });
  expect(tabsAnimate).toHaveBeenLastCalledWith([{ paddingLeft: '36px' }, { paddingLeft: '0px' }], {
    duration: 100,
    easing: 'linear',
  });
  expect(leftEl.style.position).toBe('relative');

  frame(49, 914, -35.3, 14.4, 100, 0.6);
  left.setResponsiveFloating(true);
  expect(leftAnimate).toHaveBeenLastCalledWith(
    [
      { height: '914px', top: '49px' },
      { height: '806px', top: '112px' },
    ],
    { duration: 360, easing: 'linear' }
  );
  expect(tabsAnimate).toHaveBeenLastCalledWith([{ paddingLeft: '14.4px' }, { paddingLeft: '144px' }], {
    duration: 360,
    easing: 'linear',
  });
  disposables.clear();
  expect(leftEl.style.position).toBe('fixed');
  expect(leftEl.style.left).toBe('');
  expect(leftEl.style.top).toBe('');
  expect(leftEl.style.zIndex).toBe('');
  expect(leftEl.style.transition).toBe('width 80ms linear');
  expect(leftEl.classList.contains('layout__dock--pinning')).toBe(false);
});

it('响应式同时改两侧时中间区一起补间左右边距', () => {
  const { left, right, leftAnimate, rightAnimate, centerAnimate, control } = mountResponsive({
    leftFloating: false,
    rightFloating: false,
  });
  const rects = [
    makeRect(397, 0, 837, 968),
    makeRect(397, 0, 1159, 968),
    makeRect(397, 0, 837, 968),
    makeRect(44, 0, 1512, 968),
  ];
  control.centerRect = () => rects.shift() ?? makeRect(44, 0, 1512, 968);

  right.setResponsiveFloating(true, 320);
  left.setResponsiveFloating(true, 351);

  expect(rightAnimate).toHaveBeenCalledOnce();
  expect(leftAnimate).toHaveBeenCalledOnce();
  expect(centerAnimate).toHaveBeenCalledTimes(2);
  expect(centerAnimate.mock.calls[0]).toEqual([
    [{ marginRight: '322px' }, { marginRight: '0px' }],
    { duration: 400, easing: 'linear' },
  ]);
  expect(centerAnimate.mock.calls[1]).toEqual([
    [
      { marginLeft: '353px', marginRight: '322px' },
      { marginLeft: '0px', marginRight: '0px' },
    ],
    { duration: 400, easing: 'linear' },
  ]);
  expect(centerAnimate.mock.results[0]!.value.cancel).toHaveBeenCalledOnce();
});

it.each([true, false])('响应式切换零时长或减少动态时直接完成，reduce=%s', (reduce) => {
  if (reduce) vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const { left, leftEl, leftAnimate, centerAnimate, state, control } = mountResponsive();
  control.centerRect = () => (state.left.floating ? makeRect(44, 0, 1512, 968) : makeRect(397, 0, 1159, 968));
  if (!reduce) leftEl.style.setProperty('--ts-layout-duration', '0ms');
  leftEl.style.transition = 'width 80ms linear';

  left.setResponsiveFloating(true, 351);

  expect(leftAnimate).not.toHaveBeenCalled();
  expect(centerAnimate).not.toHaveBeenCalled();
  expect(leftEl.classList.contains('layout--float')).toBe(true);
  expect(leftEl.style.transition).toBe('width 80ms linear');
});

it('浮动侧窗打开时位移和透明度分离，打断后从当前帧关闭', () => {
  const { el, animate } = mountDock();
  el.classList.add('layout--float');
  el.style.opacity = '0';
  animateVisibility(el, 'Left', true, () => {
    el.style.opacity = '1';
  });
  expect(animate).toHaveBeenNthCalledWith(
    1,
    [{ translate: expect.any(String) }, { translate: '0 0' }],
    springs['default-spatial']
  );
  expect(animate).toHaveBeenNthCalledWith(2, [{ opacity: 0 }, { opacity: 1 }], springs['fast-effects']);
  el.style.translate = '-10px';
  el.style.opacity = '0.62';
  animateVisibility(el, 'Left', false, () => {
    el.style.opacity = '0';
  });
  expect(animate).toHaveBeenNthCalledWith(
    3,
    [{ translate: '-10px' }, { translate: expect.any(String) }],
    springs['fast-effects']
  );
  expect(animate).toHaveBeenNthCalledWith(4, [{ opacity: '0.62' }, { opacity: 0 }], springs['fast-effects']);
  stopDock(el);
  for (const { value } of animate.mock.results) expect(value.cancel).toHaveBeenCalledOnce();
});
