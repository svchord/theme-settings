import { afterEach, expect, it, vi } from 'vitest';
import { installProgressFeature } from '@/features/install-progress';
import { rippleFeature } from '@/features/ripple';
import { DisposableStore } from '@/lifecycle';

const disposables = new DisposableStore();
const context = { root: document.documentElement, options: {}, disposables };

afterEach(() => {
  disposables.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  document.body.replaceChildren();
});

function mountWave(percent: number) {
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => media);
  const now = vi.spyOn(performance, 'now').mockReturnValue(0);
  let pending: FrameRequestCallback | undefined;
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    pending = fn;
    return 1;
  });
  vi.stubGlobal('cancelAnimationFrame', () => {
    pending = undefined;
  });
  const button = document.createElement('button');
  button.className = 'b3-button--progress-text';
  button.textContent = percent + '%';
  document.body.append(button);
  installProgressFeature.mount(context);
  const path = button.querySelector('path')!;
  const draw = (ms: number) => {
    now.mockReturnValue(ms);
    const callback = pending!;
    pending = undefined;
    callback(ms);
    return path.getAttribute('d')!;
  };
  return { button, media, draw, path, scheduled: () => !!pending };
}

it('安装波形每秒前进一个波长，振幅进出各用 500ms，静止时不请求帧', async () => {
  const { button, path, draw, scheduled } = mountWave(10);
  expect(scheduled()).toBe(false);
  button.textContent = '42%';
  await Promise.resolve();
  // 首点位于十二点钟方向。四分之一周期时 y 与圆弧起点 0.8 的差即为当帧振幅。
  expect(path.getAttribute('d')).toMatch(/^M7.00 0.80 /);
  expect(draw(250)).toMatch(/^M7.00 1.24 /);
  draw(500);
  const peak = draw(750);
  expect(peak).toMatch(/^M7.00 0.30 /);
  expect(draw(1750)).toBe(peak);
  draw(2500);
  button.textContent = '95%';
  await Promise.resolve();
  expect(draw(2750)).toMatch(/^M7.00 0.38 /);
  expect(draw(3000)).toMatch(/^M7.00 0.80 /);
  expect(scheduled()).toBe(false);
});

it('减少动态在播放中立即生效，卸载同时清理波形帧和偏好监听', () => {
  const { media, draw, path, scheduled } = mountWave(50);
  const initial = path.getAttribute('d');
  expect(draw(250)).not.toBe(initial);
  media.matches = true;
  media.dispatchEvent(new Event('change'));
  expect(scheduled()).toBe(false);
  expect(path.getAttribute('d')).toBe(initial);
  media.matches = false;
  media.dispatchEvent(new Event('change'));
  expect(scheduled()).toBe(true);
  disposables.clear();
  media.dispatchEvent(new Event('change'));
  expect(scheduled()).toBe(false);
  expect(path.isConnected).toBe(false);
});

it('短按释放立即补足透明度，扩张结束才淡出，旧回调不干扰下次按压', () => {
  const button = document.createElement('button');
  button.className = 'b3-button';
  document.body.append(button);
  rippleFeature.mount(context);
  button.dispatchEvent(new PointerEvent('pointerenter', { isPrimary: true }));
  const surface = button.querySelector<HTMLElement>('.theme-ripple-surface')!;
  const animate = vi.fn(() => ({
    playState: 'running',
    onfinish: undefined as (() => void) | undefined,
    cancel: vi.fn(),
  }));
  Object.defineProperty(surface, 'animate', { value: animate });
  const down = () => button.dispatchEvent(new PointerEvent('pointerdown', { isPrimary: true, buttons: 1 }));
  down();
  button.click();
  expect(surface.matches('.pressed.released')).toBe(true);
  const oldFinish = animate.mock.results[1].value.onfinish!;
  down();
  oldFinish();
  expect(surface.matches('.pressed:not(.released)')).toBe(true);
  button.click();
  animate.mock.results[3].value.onfinish!();
  expect(surface.matches('.pressed,.released')).toBe(false);
});

it('水波纹卸载还原插件写入的内联样式，不覆盖宿主后来改写的值', () => {
  const plain = document.createElement('button');
  plain.className = 'b3-button';
  const custom = document.createElement('button');
  custom.className = 'b3-button';
  custom.style.cssText = 'position:absolute;overflow:visible';
  document.body.append(plain, custom);
  rippleFeature.mount(context);
  for (const el of [plain, custom]) el.dispatchEvent(new PointerEvent('pointerenter', { isPrimary: true }));
  expect(plain.style.position).toBe('relative');
  expect(plain.style.overflow).toBe('hidden');
  expect(custom.style.position).toBe('absolute');

  plain.style.position = 'fixed';
  disposables.clear();
  expect(plain.style.position).toBe('fixed');
  expect(plain.style.overflow).toBe('');
  expect(plain.classList.contains('theme-ripple-host')).toBe(false);
  expect(custom.style.position).toBe('absolute');
  expect(custom.style.overflow).toBe('visible');
});

it('宿主覆盖波纹标记再移除整个容器也会回收', async () => {
  const box = document.createElement('div');
  box.innerHTML = '<button class="b3-button">OK</button>';
  document.body.append(box);
  rippleFeature.mount(context);
  const button = box.querySelector('button')!;
  button.dispatchEvent(new PointerEvent('pointerenter', { isPrimary: true }));
  expect(button.querySelector('.theme-ripple-surface')).not.toBeNull();
  button.className = 'b3-button';
  box.remove();
  await Promise.resolve();
  expect(button.querySelector('.theme-ripple-surface')).toBeNull();
  expect(button.style.position).toBe('');
  expect(button.style.overflow).toBe('');
});

it('水波纹宿主节点移出 DOM 后主动回收 surface 与内联样式', async () => {
  const item = document.createElement('div');
  item.className = 'b3-menu__item';
  document.body.append(item);
  rippleFeature.mount(context);
  item.dispatchEvent(new PointerEvent('pointerenter', { isPrimary: true }));
  expect(item.querySelector('.theme-ripple-surface')).not.toBeNull();

  item.remove();
  await Promise.resolve();
  expect(item.style.position).toBe('');
  expect(item.style.overflow).toBe('');
  expect(item.querySelector('.theme-ripple-surface')).toBeNull();
});

it('触摸滚动判定期间卸载不会延迟启动波纹', () => {
  vi.useFakeTimers();
  const button = document.createElement('button');
  button.className = 'b3-button';
  document.body.append(button);
  rippleFeature.mount(context);
  button.dispatchEvent(new PointerEvent('pointerdown', { isPrimary: true, pointerType: 'touch' }));
  expect(vi.getTimerCount()).toBe(1);
  disposables.clear();
  expect(vi.getTimerCount()).toBe(0);
});
