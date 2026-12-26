import { afterEach, expect, it, vi } from 'vitest';
import { captureDock } from '@/features/dock/geometry';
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
  document.documentElement.removeAttribute('data-ts-dock-anim');
  document.documentElement.style.removeProperty('--ts-dock-rail-left');
  document.documentElement.style.removeProperty('--ts-dock-rail-right');
});

const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function makeAnimate() {
  return vi.fn(() => ({ playState: 'running', cancel: vi.fn() }) as unknown as Animation);
}

function mountFeature() {
  dockAnimFeature.mount({ root: document.documentElement, options: {}, disposables });
}

function mountDock(options: { width?: number; css?: string; panel?: boolean } = {}) {
  const { width = 400, css = '--ts-layout-duration:.4s;--ts-layout-easing:linear', panel = false } = options;
  const el = document.createElement('div');
  el.className = 'fn__flex-column layout__dockl';
  el.style.cssText = `width:${width}px;${css}`;
  const panels: HTMLElement[] = [];
  if (panel) {
    const first = document.createElement('div');
    first.className = 'fn__flex-1 fn__flex';
    vi.spyOn(first, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, width, 250));
    el.append(first);
    panels.push(first);
  }
  const animate = makeAnimate();
  Object.defineProperty(el, 'animate', { value: animate });
  document.body.append(el);
  const dock = {
    layout: { element: el },
    hasActive: () => true,
    hideDock() {
      el.style.width = '0px';
    },
    showDock() {
      el.style.width = width + 'px';
    },
  };
  vi.stubGlobal('siyuan', { layout: { leftDock: dock } });
  mountFeature();
  return { el, dock, animate, panels };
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
  const control = {
    centerRect: (): DOMRect => {
      const left = state.left.floating ? 44 : 397;
      const right = state.right.floating ? 1556 : 1234;
      return makeRect(left, 0, right - left, 968);
    },
  };
  const leftAnimate = makeAnimate();
  const rightAnimate = makeAnimate();
  const centerAnimate = makeAnimate();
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
  mountFeature();
  return { left, right, leftEl, rightEl, center, leftAnimate, rightAnimate, centerAnimate, state, control };
}

it('固定侧窗使用布局时序，旧 --ts-dock-resize-* 不再生效', async () => {
  const { el, dock, animate } = mountDock();
  el.style.setProperty('--ts-dock-resize-duration', '90ms');
  el.style.setProperty('--ts-dock-resize-easing', 'ease-in');
  dock.hideDock();
  await settle();
  expect(animate).toHaveBeenCalledWith([{ width: '400px' }, { width: '0px' }], {
    duration: 400,
    easing: 'linear',
  });
});

it('连续开合时从实时页签 padding 起播，不沿用上一条动画前的缓存值', async () => {
  const layout = document.createElement('div');
  layout.className = 'layout';
  vi.spyOn(layout, 'getBoundingClientRect').mockReturnValue(makeRect(44, 0, 1512, 968));
  const el = document.createElement('div');
  el.className = 'fn__flex-column layout__dockl';
  el.style.cssText = 'width:400px;--ts-layout-duration:.4s;--ts-layout-easing:linear';
  const center = document.createElement('div');
  center.className = 'layout__center';
  const host = document.createElement('div');
  host.className = 'fn__flex';
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(makeRect(44, 0, 1512, 42));
  const bar = document.createElement('div');
  bar.className = 'layout-tab-bar';
  host.append(bar);
  center.append(host);
  layout.append(el, center);
  document.body.append(layout);
  const drag = document.createElement('div');
  drag.id = 'drag';
  vi.spyOn(drag, 'getBoundingClientRect').mockReturnValue(makeRect(157, 0, 1278, 42));
  document.body.append(drag);

  const animate = makeAnimate();
  const tabsAnimate = makeAnimate();
  Object.defineProperty(el, 'animate', { value: animate });
  Object.defineProperty(host, 'animate', { value: tabsAnimate });
  const dock = {
    layout: { element: el },
    hasActive: () => true,
    hideDock() {
      el.style.width = '0px';
    },
    showDock() {
      el.style.width = '400px';
    },
  };
  vi.stubGlobal('siyuan', { layout: { leftDock: dock } });
  mountFeature();

  const finish = () => {
    (tabsAnimate.mock.results.at(-1)?.value as unknown as { onfinish?: () => void } | undefined)?.onfinish?.();
    (animate.mock.results.at(-1)?.value as unknown as { onfinish?: () => void } | undefined)?.onfinish?.();
  };

  dock.hideDock();
  await settle();
  expect(tabsAnimate).toHaveBeenLastCalledWith([{ paddingLeft: '0px' }, { paddingLeft: '113px' }], {
    duration: 400,
    easing: 'linear',
  });
  finish();
  expect(host.style.paddingLeft).toBe('113px');

  // 模拟宿主在稳定期自己改写 padding：下一次补间起点要读实时值。
  host.style.paddingLeft = '90px';
  dock.showDock();
  await settle();
  expect(tabsAnimate).toHaveBeenLastCalledWith([{ paddingLeft: '90px' }, { paddingLeft: '0px' }], {
    duration: 400,
    easing: 'linear',
  });
  finish();
  expect(host.style.paddingLeft).toBe('');

  dock.hideDock();
  await settle();
  expect(tabsAnimate).toHaveBeenLastCalledWith([{ paddingLeft: '0px' }, { paddingLeft: '113px' }], {
    duration: 400,
    easing: 'linear',
  });
});

it('顶栏图标移除与 dock 展开同帧时页签从稳定基线起播', async () => {
  const layout = document.createElement('div');
  layout.className = 'layout';
  vi.spyOn(layout, 'getBoundingClientRect').mockReturnValue(makeRect(44, 0, 1512, 968));
  const el = document.createElement('div');
  el.className = 'fn__flex-column layout__dockl';
  el.style.cssText = 'width:0px;--ts-layout-duration:.4s;--ts-layout-easing:linear';
  const center = document.createElement('div');
  center.className = 'layout__center';
  const host = document.createElement('div');
  host.className = 'fn__flex';
  host.style.paddingLeft = '144px';
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(makeRect(44, 0, 1512, 42));
  host.append(Object.assign(document.createElement('div'), { className: 'layout-tab-bar' }));
  center.append(host);
  layout.append(el, center);
  document.body.append(layout);
  let dragLeft = 188;
  const drag = document.createElement('div');
  drag.id = 'drag';
  vi.spyOn(drag, 'getBoundingClientRect').mockImplementation(() => makeRect(dragLeft, 0, 1278, 42));
  document.body.append(drag);

  const animate = makeAnimate();
  const tabsAnimate = makeAnimate();
  Object.defineProperty(el, 'animate', { value: animate });
  Object.defineProperty(host, 'animate', { value: tabsAnimate });
  vi.stubGlobal('siyuan', { layout: { leftDock: { layout: { element: el }, hasActive: () => true } } });
  mountFeature();

  // 插件入口从顶栏移走：宿主先把页签 padding 从 144 改成 113，同时展开 dock。
  dragLeft = 157;
  host.style.paddingLeft = '113px';
  el.style.width = '400px';
  await settle();
  expect(tabsAnimate).toHaveBeenLastCalledWith([{ paddingLeft: '144px' }, { paddingLeft: '0px' }], {
    duration: 400,
    easing: 'linear',
  });
});

it('固定切浮动时宿主同步写页签 padding 仍从上一帧基线起播', async () => {
  const layout = document.createElement('div');
  layout.className = 'layout';
  vi.spyOn(layout, 'getBoundingClientRect').mockReturnValue(makeRect(44, 0, 1512, 968));
  const el = document.createElement('div');
  el.className = 'fn__flex-column layout__dockl';
  el.style.cssText = 'width:400px;--ts-layout-duration:.4s;--ts-layout-easing:linear';
  const center = document.createElement('div');
  center.className = 'layout__center';
  const host = document.createElement('div');
  host.className = 'fn__flex';
  vi.spyOn(host, 'getBoundingClientRect').mockReturnValue(makeRect(44, 0, 1512, 42));
  host.append(Object.assign(document.createElement('div'), { className: 'layout-tab-bar' }));
  center.append(host);
  layout.append(el, center);
  document.body.append(layout);
  const drag = document.createElement('div');
  drag.id = 'drag';
  vi.spyOn(drag, 'getBoundingClientRect').mockReturnValue(makeRect(157, 0, 1278, 42));
  document.body.append(drag);

  const animate = makeAnimate();
  const tabsAnimate = makeAnimate();
  Object.defineProperty(el, 'animate', { value: animate });
  Object.defineProperty(host, 'animate', { value: tabsAnimate });
  const dock = {
    layout: { element: el },
    hasActive: () => true,
    // 宿主在 class 切换后同步写入了终值 padding。
    togglePin() {
      el.classList.add('layout--float');
      host.style.paddingLeft = '113px';
    },
  };
  vi.stubGlobal('siyuan', { layout: { leftDock: dock } });
  mountFeature();

  dock.togglePin();
  await settle();
  expect(tabsAnimate).toHaveBeenCalledWith([{ paddingLeft: '0px' }, { paddingLeft: '113px' }], {
    duration: 400,
    easing: 'linear',
  });
});

it('没有主题布局变量时，固定态尺寸补间回落到无过冲的 layout-spatial', async () => {
  const { dock, animate } = mountDock({ css: '' });
  dock.hideDock();
  await settle();
  expect(animate).toHaveBeenCalledWith(
    [{ width: '400px' }, { width: '0px' }],
    expect.objectContaining(springs['layout-spatial'])
  );
});

it.each([true, false])('零时长或减少动态时同步清理侧窗，reduce=%s', async (reduce) => {
  vi.stubGlobal('matchMedia', () => ({ matches: reduce }));
  const { el, dock, animate } = mountDock();
  if (!reduce) el.style.setProperty('--ts-layout-duration', '0ms');
  el.style.transition = 'width 80ms linear';
  dock.hideDock();
  await settle();
  expect(el.style.width).toBe('0px');
  dock.showDock();
  await settle();
  expect(el.style.width).toBe('400px');
  expect(animate).not.toHaveBeenCalled();
  expect(el.classList.contains('layout__dock--resizing')).toBe(false);
  expect(el.hasAttribute('data-ts-dock-freeze')).toBe(false);
  expect(el.style.transition).toBe('width 80ms linear');
});

it('拖动分割线后宿主空调用 hideDock 不会重播尺寸动画或禁用面板', async () => {
  const { el, dock, animate } = mountDock();
  dock.hideDock = vi.fn();
  const divider = document.createElement('div');
  divider.className = 'layout__resize layout__resize--lr';
  el.after(divider);

  divider.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  el.style.width = '408px';
  dock.hideDock();
  await settle();

  expect(animate).not.toHaveBeenCalled();
  expect(el.style.pointerEvents).toBe('');
  expect(el.classList.contains('layout__dock--resizing')).toBe(false);
});

it('连续反向时从当前宽度续播，时长与圆角的 CSS 反向过渡成比例', async () => {
  const { el, dock, animate } = mountDock();
  const realStyle = window.getComputedStyle.bind(window);
  let width = '400px';
  vi.spyOn(window, 'getComputedStyle').mockImplementation((node) => {
    const style = realStyle(node);
    if (node === el) style.width = width;
    return style;
  });
  dock.hideDock();
  await settle();
  width = '250px';
  dock.showDock();
  await settle();
  expect(animate).toHaveBeenLastCalledWith([{ width: '250px' }, { width: '400px' }], {
    duration: 150,
    easing: 'linear',
  });
  width = '320px';
  dock.hideDock();
  await settle();
  expect(animate).toHaveBeenLastCalledWith([{ width: '320px' }, { width: '0px' }], { duration: 320, easing: 'linear' });
});

it('卸载时解除侧窗裁切、冻结和过渡锁，重挂载后再次捕获快照', async () => {
  const { el, dock, animate, panels } = mountDock({ css: 'transition:width 80ms linear', panel: true });
  const panel = panels[0]!;
  panel.classList.add('fn__none');
  dock.hideDock();
  await settle();
  expect(panel.classList.contains('layout__dock-panel--kept')).toBe(true);
  expect(el.dataset.tsDockFreeze).toBe('width');
  expect(el.style.transition).toBe('none');
  disposables.clear();
  expect(animate.mock.results[0]!.value.cancel).toHaveBeenCalledOnce();
  expect(el.style.transition).toBe('width 80ms linear');
  expect(el.style.pointerEvents).toBe('');
  expect(el.dataset.tsDockFreeze).toBeUndefined();
  expect(el.style.getPropertyValue('--ts-dock-panel-size')).toBe('');
  expect(el.classList.contains('layout__dock--resizing')).toBe(false);
  expect(panel.classList.contains('layout__dock-panel--kept')).toBe(false);

  dock.showDock();
  panel.classList.remove('fn__none');
  mountFeature();
  panel.classList.add('fn__none');
  dock.hideDock();
  await settle();
  expect(panel.classList.contains('layout__dock-panel--kept')).toBe(true);
});

it('替换侧窗实例后按新 DOM 捕获快照，不依赖方法补丁', async () => {
  const { el, dock, animate } = mountDock();
  expect(Object.hasOwn(dock, 'hideDock')).toBe(true);
  const nextEl = document.createElement('div');
  nextEl.className = 'fn__flex-column layout__dockl';
  nextEl.style.cssText = 'width:300px;--ts-layout-duration:.2s;--ts-layout-easing:linear';
  const nextAnimate = makeAnimate();
  Object.defineProperty(nextEl, 'animate', { value: nextAnimate });
  document.body.append(nextEl);
  const nextDock = {
    layout: { element: nextEl },
    hideDock() {
      nextEl.style.width = '0px';
    },
  };
  vi.stubGlobal('siyuan', { layout: { leftDock: nextDock } });
  document.dispatchEvent(new Event('keydown'));
  nextEl.style.width = '0px';
  await settle();
  expect(animate).not.toHaveBeenCalled();
  expect(nextAnimate).toHaveBeenCalledWith([{ width: '300px' }, { width: '0px' }], {
    duration: 200,
    easing: 'linear',
  });
  disposables.clear();
  expect(el.style.width).toBe('400px');
  expect(Object.hasOwn(nextDock, 'hideDock')).toBe(true);
});

it('同尺寸切换面板 tab 只刷新基线，不播动画', async () => {
  const { el, dock, animate, panels } = mountDock({ panel: true });
  const first = panels[0]!;
  const second = document.createElement('div');
  second.className = 'fn__flex-1 fn__flex fn__none';
  vi.spyOn(second, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 400, 250));
  el.append(second);
  first.classList.add('fn__none');
  second.classList.remove('fn__none');
  await settle();
  expect(animate).not.toHaveBeenCalled();
  dock.hideDock();
  await settle();
  expect(animate).toHaveBeenCalledOnce();
  expect(second.classList.contains('layout__dock-panel--kept')).toBe(true);
});

it('侧栏关闭时面板节点已被移除，仍用原尺寸做容器收起与边缘渐隐', async () => {
  const { el, dock, animate, panels } = mountDock({ panel: true });
  const panel = panels[0]!;
  panel.remove();
  dock.hideDock();
  await settle();
  expect(animate).toHaveBeenCalledWith([{ width: '400px' }, { width: '0px' }], expect.any(Object));
  expect(el.dataset.tsDockFreeze).toBe('width');
  expect(el.style.getPropertyValue('--ts-dock-panel-size')).toBe('400px');
});

it('浮动侧窗打开时位移和透明度分离，打断后从当前帧关闭', async () => {
  const el = document.createElement('div');
  el.className = 'layout__dockl layout--float';
  el.style.cssText = 'width:400px;opacity:0;--ts-layout-duration:.4s;--ts-layout-easing:linear';
  const animate = makeAnimate();
  Object.defineProperty(el, 'animate', { value: animate });
  document.body.append(el);
  const before = captureDock(el, 'Left');
  el.style.opacity = '1';
  const after = captureDock(el, 'Left');
  animateVisibility(el, 'Left', before, after);
  expect(animate).toHaveBeenNthCalledWith(
    1,
    [{ translate: expect.any(String) }, { translate: '0 0' }],
    springs['default-spatial']
  );
  expect(animate).toHaveBeenNthCalledWith(2, [{ opacity: 0 }, { opacity: 1 }], springs['fast-effects']);
  el.style.translate = '-10px';
  el.style.opacity = '0.62';
  const mid = captureDock(el, 'Left');
  el.style.opacity = '0';
  const closed = captureDock(el, 'Left');
  animateVisibility(el, 'Left', mid, closed, {
    kind: 'visibility',
    look: mid.look,
    center: null,
    tabPad: 0,
    translate: '-10px',
    opacity: '0.62',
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

it('响应式自动浮动复用固定到浮动的补间', async () => {
  const { left, leftEl, centerAnimate, leftAnimate } = mountResponsive();

  expect(left.setResponsiveFloating(true, 351)).toBe(true);
  await settle();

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
  leftAnimate.mock.results[0]!.value.onfinish?.({} as AnimationPlaybackEvent);
  expect(leftEl.classList.contains('layout__dock--pinning')).toBe(false);
});

it('响应式恢复固定时复用浮动到固定的补间', async () => {
  const { left, leftEl, centerAnimate, leftAnimate } = mountResponsive({ leftFloating: true });

  expect(left.setResponsiveFloating(false, 351)).toBe(true);
  await settle();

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

it('固定与浮动连续反向时从同一帧续接侧窗、中心区与页签让位，卸载后恢复定位', async () => {
  const { left, leftEl, center, leftAnimate, centerAnimate, state } = mountResponsive();
  const drag = document.createElement('div');
  drag.id = 'drag';
  document.body.append(drag);
  vi.spyOn(drag, 'getBoundingClientRect').mockReturnValue(makeRect(144, 0, 100, 32));
  center.innerHTML = '<div><div class="layout-tab-bar"></div></div>';
  const tabs = center.firstElementChild as HTMLElement;
  const tabsAnimate = makeAnimate();
  Object.defineProperty(tabs, 'animate', { value: tabsAnimate });
  leftEl.style.transition = 'width 80ms linear';
  const frame = (top: number, height: number, margin: number, pad: number, duration: number, progress: number) => {
    const side = leftAnimate.mock.results.at(-1)!.value as unknown as {
      effect?: unknown;
      cancel: ReturnType<typeof vi.fn>;
    };
    side.effect = { getComputedTiming: () => ({ duration, progress }) };
    const rect = vi.mocked(leftEl.getBoundingClientRect);
    rect.mockReturnValue(makeRect(44, top, 351, height));
    leftEl.style.height = height + 'px';
    side.cancel.mockImplementation(() => {
      rect.mockImplementation(() => (state.left.floating ? state.left.floatingRect : state.left.fixed));
      const target = state.left.floating ? state.left.floatingRect : state.left.fixed;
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
  await settle();
  frame(59.5, 896, 264.75, 36, 400, 0.25);
  left.setResponsiveFloating(false);
  await settle();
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
  await settle();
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

it('响应式同时改两侧时中间区一起补间左右边距', async () => {
  const { left, right, leftAnimate, rightAnimate, centerAnimate } = mountResponsive({
    leftFloating: false,
    rightFloating: false,
  });

  right.setResponsiveFloating(true, 320);
  await settle();
  expect(rightAnimate).toHaveBeenCalledOnce();
  expect(centerAnimate).toHaveBeenNthCalledWith(1, [{ marginRight: '322px' }, { marginRight: '0px' }], {
    duration: 400,
    easing: 'linear',
  });

  left.setResponsiveFloating(true, 351);
  await settle();
  expect(leftAnimate).toHaveBeenCalledOnce();
  expect(centerAnimate.mock.calls.at(-1)).toEqual([
    [
      { marginLeft: '353px', marginRight: '322px' },
      { marginLeft: '0px', marginRight: '0px' },
    ],
    { duration: 400, easing: 'linear' },
  ]);
  expect(centerAnimate.mock.results[0]!.value.cancel).toHaveBeenCalledOnce();
});

it.each([true, false])('响应式切换零时长或减少动态时直接完成，reduce=%s', async (reduce) => {
  if (reduce) vi.stubGlobal('matchMedia', () => ({ matches: true }));
  const { left, leftEl, leftAnimate, centerAnimate } = mountResponsive();
  if (!reduce) leftEl.style.setProperty('--ts-layout-duration', '0ms');
  leftEl.style.transition = 'width 80ms linear';

  left.setResponsiveFloating(true, 351);
  await settle();

  expect(leftAnimate).not.toHaveBeenCalled();
  expect(centerAnimate).not.toHaveBeenCalled();
  expect(leftEl.classList.contains('layout--float')).toBe(true);
  expect(leftEl.style.transition).toBe('width 80ms linear');
});
