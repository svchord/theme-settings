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
    config: { tabs: [], texts: {} },
    options: {},
    getValues: () => ({}),
    disposables,
  });
  return { el, dock, animate };
}

it.each([
  ['.4s', 400],
  ['0ms', 0],
] as const)('固定侧窗优先使用布局时序 %s', (duration, expected) => {
  const { el, dock, animate } = mountDock();
  el.style.setProperty('--ts-layout-duration', duration);
  el.style.setProperty('--ts-dock-resize-duration', '90ms');
  el.style.setProperty('--ts-dock-resize-easing', 'ease-in');
  dock.hideDock();
  expect(animate).toHaveBeenCalledWith([{ width: '400px' }, { width: '0px' }], {
    duration: expected,
    easing: 'linear',
  });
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
