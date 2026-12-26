import { afterEach, expect, it, vi } from 'vitest';
import { DisposableStore } from '@/lifecycle';
import { tabAnimFeature } from '@/features/tab-bar/tab-anim';

const disposables = new DisposableStore();
afterEach(() => {
  disposables.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
});

function setup() {
  vi.useFakeTimers();
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => media);
  const bar = document.createElement('div');
  bar.className = 'tabs';
  bar.style.columnGap = '6px';
  const trigger = document.createElement('li');
  trigger.className = 'b3-list-item';
  trigger.dataset.type = 'navigation-file';
  document.body.append(bar, trigger);
  const head = document.createElement('div');
  head.className = 'item';
  let width = 160;
  head.getBoundingClientRect = () => new DOMRect(0, 0, width, 36);
  const animate = vi.fn(() => ({
    playState: 'running',
    cancel: vi.fn(),
    effect: { getComputedTiming: () => ({ progress: 0.45 }) },
    onfinish: null as (() => void) | null,
  }));
  Object.defineProperty(head, 'animate', { value: animate });
  const callback = vi.fn();
  class Wnd {
    parent = { type: 'center' };
    addTab(tab: { callback: (tab: unknown) => void }) {
      bar.append(head);
      tab.callback({ headElement: head });
    }
  }
  const wnd = new Wnd();
  vi.stubGlobal('siyuan', { layout: { centerLayout: { children: [wnd] } } });
  tabAnimFeature.mount({ root: document.documentElement, options: { selector: '.tabs' }, disposables });
  const open = () => {
    trigger.click();
    wnd.addTab({ callback });
  };
  const close = () => {
    width = 72;
    head.style.maxWidth = '0px';
  };
  return { media, head, animate, callback, open, close, wnd, trigger, Wnd };
}

it.each(['settings', 'toggle', 'action'])('无关点击不会让下一次程序化打开延迟初始化 %s', (source) => {
  const { trigger, wnd, callback } = setup();
  trigger.click();
  const child = document.createElement('span');
  if (source === 'settings') {
    delete trigger.dataset.type;
    trigger.dataset.name = 'appearance';
  } else child.className = 'b3-list-item__' + source;
  trigger.append(child);
  child.click();
  wnd.addTab({ callback });
  expect(callback).toHaveBeenCalledOnce();
});

it('文档页签按 Chromium EASE_OUT 开合，只有关闭扣除等待首帧的时间', async () => {
  const { open, close, animate, callback, head } = setup();
  const easing = 'cubic-bezier(0.3333333333333333, 0.6666666666666666, 0.6666666666666666, 1)';
  head.style.cssText = '--ts-layout-duration:50ms;--ts-layout-easing:linear;--ts-motion-default-effects-duration:0ms';
  open();
  expect(callback).not.toHaveBeenCalled();
  await Promise.resolve();
  vi.advanceTimersToNextFrame();
  expect(animate).toHaveBeenCalledWith(
    [
      { maxWidth: '0px', marginRight: '-6px' },
      { maxWidth: '160px', marginRight: expect.stringMatching(/^0(px)?$/) },
    ],
    expect.objectContaining({ duration: 200, easing })
  );
  expect(head.style.flex).toBe('');
  expect(head.style.width).toBe('');
  animate.mock.results[0].value.onfinish();
  expect(callback).toHaveBeenCalledOnce();
  expect(head.style.width).toBe('');
  const start = performance.now();
  close();
  await Promise.resolve();
  vi.advanceTimersToNextFrame();
  const [, timing] = animate.mock.calls[1] as unknown as [Keyframe[], KeyframeAnimationOptions];
  expect(timing.easing).toBe(easing);
  expect(timing.duration).toBe(200 - (performance.now() - start));
});

it('已启用减少动态时跳过开合，并同步创建编辑器', async () => {
  const { open, close, media, callback, animate } = setup();
  media.matches = true;
  open();
  expect(callback).toHaveBeenCalledOnce();
  await Promise.resolve();
  vi.advanceTimersToNextFrame();
  close();
  await Promise.resolve();
  vi.advanceTimersByTime(650);
  expect(animate).not.toHaveBeenCalled();
  expect(callback).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it.each(['same-task', 'before-frame', 'running'])('展开时关闭不会再创建编辑器，阶段 %s', async (stage) => {
  const { open, close, animate, callback, head } = setup();
  open();
  if (stage !== 'same-task') await Promise.resolve();
  if (stage === 'running') {
    vi.advanceTimersToNextFrame();
    head.style.marginRight = '-3px';
  }
  close();
  await Promise.resolve();
  vi.advanceTimersToNextFrame();
  if (stage === 'running') {
    expect(animate.mock.results[0].value.cancel).toHaveBeenCalledOnce();
    expect(animate).toHaveBeenLastCalledWith(
      [
        { width: '72px', marginRight: '-3px' },
        { width: '0px', marginRight: '-6px' },
      ],
      expect.anything()
    );
  } else expect(animate).toHaveBeenCalledOnce();
  disposables.clear();
  vi.advanceTimersByTime(650);
  expect(callback).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it.each(['dispose', 'reduce'])('卸载或切入减少动态会立即完成仍有效的页签，阶段 %s', async (stage) => {
  const { open, media, animate, callback, head } = setup();
  open();
  await Promise.resolve();
  if (stage === 'dispose') disposables.clear();
  else {
    vi.advanceTimersToNextFrame();
    media.matches = true;
    media.dispatchEvent(new Event('change'));
    expect(animate.mock.results[0].value.cancel).toHaveBeenCalledOnce();
  }
  vi.advanceTimersByTime(650);
  expect(head.style.width).toBe('');
  expect(head.style.getPropertyValue('--ts-left-alpha')).toBe('');
  if (stage === 'dispose') expect(animate).not.toHaveBeenCalled();
  expect(callback).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it('其他插件放回旧 addTab 后重新启用，仍会延迟中间页签回调且只执行一次', () => {
  const { Wnd, open, callback } = setup();
  const saved = Wnd.prototype.addTab;
  Wnd.prototype.addTab = vi.fn();
  disposables.clear();
  Wnd.prototype.addTab = saved;
  open();
  expect(callback).toHaveBeenCalledOnce();
  callback.mockClear();
  tabAnimFeature.mount({ root: document.documentElement, options: { selector: '.tabs' }, disposables });
  open();
  expect(callback).not.toHaveBeenCalled();
  vi.advanceTimersByTime(700);
  expect(callback).toHaveBeenCalledOnce();
});

it('addTab 返回后还原回调，卸载时保留后来安装的补丁', () => {
  const { wnd, trigger, Wnd, callback } = setup();
  const tab = { callback };
  trigger.click();
  wnd.addTab(tab);
  expect(tab.callback).toBe(callback);
  const other = vi.fn();
  Wnd.prototype.addTab = other;
  disposables.clear();
  expect(wnd.addTab).toBe(other);
});
