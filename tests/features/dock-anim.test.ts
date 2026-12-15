import { afterEach, expect, it, vi } from 'vitest';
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
  expect(el.style.zIndex).toBe('1');
  disposables.clear();
  expect(cancel).toHaveBeenCalledOnce();
  expect(el.style.position).toBe('');
  expect(el.style.zIndex).toBe('');
  expect(el.style.transition).toBe('width 80ms linear');
});
