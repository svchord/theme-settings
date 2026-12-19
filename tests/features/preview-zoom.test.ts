import { afterEach, expect, it, vi } from 'vitest';
import { previewZoomFeature } from '@/features/preview-zoom';
import { DisposableStore } from '@/lifecycle';

const disposables = new DisposableStore();

afterEach(() => {
  disposables.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
});

function nextFrame() {
  return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

interface FakeAnimation {
  cancel: ReturnType<typeof vi.fn>;
  onfinish: (() => void) | null;
}

function stubAnimate() {
  const animations: FakeAnimation[] = [];
  const animate = vi.fn(() => {
    const animation: FakeAnimation = { cancel: vi.fn(), onfinish: null };
    animations.push(animation);
    return animation;
  });
  const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
  Object.defineProperty(Element.prototype, 'animate', { value: animate, configurable: true });
  disposables.add({
    dispose() {
      if (descriptor) Object.defineProperty(Element.prototype, 'animate', descriptor);
      else Reflect.deleteProperty(Element.prototype, 'animate');
    },
  });
  return { animate, animations };
}

function setupPreview() {
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const element = document.createElement('div');
  element.className = 'item__preview';
  element.getBoundingClientRect = () =>
    element.classList.contains('item__preview--fullscreen')
      ? new DOMRect(250, 75, 1100, 850)
      : new DOMRect(609, element.previousElementSibling ? 528 : 103, 701, 393);
  element.addEventListener('click', () => {
    element.classList.toggle('item__preview--fullscreen');
  });
  document.body.append(element);
  previewZoomFeature.mount({ root: document.documentElement, options: {}, disposables });
  return element;
}

it('点击预览时按前后矩形做 FLIP，并用主题 default spatial 弹簧回收 transition', async () => {
  const { animate, animations } = stubAnimate();
  const element = setupPreview();

  element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(element.classList.contains('item__preview--fullscreen')).toBe(true);
  expect(element.style.transition).toBe('none');
  await nextFrame();

  expect(animate).toHaveBeenCalledTimes(2);
  const [frames, options] = animate.mock.calls[0] as unknown as [Record<string, string>[], Record<string, unknown>];
  expect(frames[0].transform).toContain('translate(359px,');
  expect(frames[0].clipPath).toMatch(/^inset\(116\./);
  expect(frames[1].transform).toBe('translate(0px, 0px) scale(1)');
  expect(element.previousElementSibling?.className).toBe('theme-preview-zoom-placeholder');
  expect(options).toMatchObject({ duration: 450, fill: 'both' });
  expect(String(options.easing)).toMatch(/^linear\(/);
  expect(frames.every((frame) => !('backgroundColor' in frame))).toBe(true);
  const [background, effects] = animate.mock.calls[1] as unknown as [
    Record<string, string[]>,
    { duration: number; easing: string },
  ];
  expect(background.backgroundColor[0]).toBe('transparent');
  expect(effects.duration).toBe(190);
  const values = effects.easing.slice(7, -1).split(',').map(Number);
  expect(values).toEqual([...values].sort((a, b) => a - b));
  expect(Math.max(...values)).toBe(1);

  animations[0].onfinish?.();
  expect(animations[0].cancel).toHaveBeenCalledOnce();
  expect(animations[1].cancel).toHaveBeenCalledOnce();
  expect(element.style.transition).toBe('');

  element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await nextFrame();
  expect(animate).toHaveBeenCalledTimes(4);
  const [closing] = animate.mock.calls[2] as unknown as [Record<string, string>[]];
  expect(closing).toEqual([frames[1], frames[0]]);
  expect(element.classList.contains('item__preview--fullscreen')).toBe(true);
  animations[2].onfinish?.();
  expect(animations[3].cancel).toHaveBeenCalledOnce();
  expect(element.classList.contains('item__preview--fullscreen')).toBe(false);
  expect(element.previousElementSibling).toBeNull();
});

it('减少动态时不接管，卸载时取消进行中的动画并恢复 transition', async () => {
  const { animate, animations } = stubAnimate();
  const reduced = vi.fn(() => ({ matches: true }));
  vi.stubGlobal('matchMedia', reduced);
  const element = document.createElement('div');
  element.className = 'item__preview';
  element.getBoundingClientRect = () =>
    element.classList.contains('item__preview--fullscreen')
      ? new DOMRect(250, 75, 1100, 850)
      : new DOMRect(609, 103, 701, 393);
  element.addEventListener('click', () => {
    element.classList.toggle('item__preview--fullscreen');
  });
  document.body.append(element);
  previewZoomFeature.mount({ root: document.documentElement, options: {}, disposables });
  element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await nextFrame();
  expect(animate).not.toHaveBeenCalled();

  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await nextFrame();
  expect(animate).toHaveBeenCalledTimes(2);
  expect(element.style.transition).toBe('none');

  disposables.clear();
  expect(animations[0].cancel).toHaveBeenCalledOnce();
  expect(animations[1].cancel).toHaveBeenCalledOnce();
  expect(element.style.transition).toBe('');
  element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await nextFrame();
  expect(animate).toHaveBeenCalledTimes(2);
});

it('selector 选项只接管匹配的预览元素', async () => {
  const { animate } = stubAnimate();
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  const element = document.createElement('div');
  element.className = 'item__preview custom';
  element.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100);
  element.addEventListener('click', () => element.classList.toggle('item__preview--fullscreen'));
  document.body.append(element);
  previewZoomFeature.mount({ root: document.documentElement, options: { selector: '.other' }, disposables });
  element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  await nextFrame();
  expect(animate).not.toHaveBeenCalled();
});

it('宽图以 cover 比例等比缩放，左右居中裁切', async () => {
  const { animate } = stubAnimate();
  const element = setupPreview();
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = 2000;
      naturalHeight = 1000;
    }
  );
  element.style.backgroundImage = 'url("preview.png")';
  element.click();
  await nextFrame();

  const [frames] = animate.mock.calls[0] as unknown as [Record<string, string>[]];
  const [, dx, dy, scale] = frames[0].transform.match(/translate\((.*)px, (.*)px\) scale\((.*)\)/)!.map(Number);
  expect(scale).toBeCloseTo(786 / 1100);
  expect(dx + 550 * scale).toBeCloseTo(359 + 701 / 2);
  expect(dy + 425 * scale).toBeCloseTo(28 + 393 / 2);
});

it('连续切换从当前变换、裁剪和底色出发，始终使用最初量到的两端', async () => {
  const { animate, animations } = stubAnimate();
  const element = setupPreview();
  element.style.transition = 'height 1s';
  element.style.backgroundColor = 'rgb(10, 20, 30)';
  element.click();
  await nextFrame();
  const [ends] = animate.mock.calls[0] as unknown as [Keyframe[]];
  const stale = animations[0].onfinish!;

  for (let i = 1; i <= 3; i++) {
    // jsdom 不执行 WAAPI 插值，用不同的中间帧模拟已播放的画面。
    element.style.transform = `matrix(0.8, 0, 0, 0.8, ${i}, 80)`;
    element.style.clipPath = `inset(${i}px 0px round 4px)`;
    element.style.backgroundColor = `rgba(10, 20, 30, 0.${i})`;
    element.click();
    if (i === 2) animations[2].onfinish?.();
    await nextFrame();

    const index = 2 * i;
    expect(animations[index - 2].cancel).toHaveBeenCalledOnce();
    expect(animations[index - 1].cancel).toHaveBeenCalledOnce();
    expect(animate.mock.calls[index]).toEqual([
      [
        { transformOrigin: '0 0', transform: element.style.transform, clipPath: element.style.clipPath },
        ends[(i + 1) % 2],
      ],
      expect.objectContaining({ duration: 450 }),
    ]);
    expect(animate.mock.calls[index + 1]).toEqual([
      { backgroundColor: [element.style.backgroundColor, i % 2 ? 'transparent' : 'rgb(10, 20, 30)'] },
      expect.objectContaining({ duration: 190 }),
    ]);
    expect(document.querySelectorAll('.theme-preview-zoom-placeholder')).toHaveLength(1);
  }

  stale();
  expect(element.style.transition).toBe('none');
  expect(element.classList.contains('item__preview--fullscreen')).toBe(true);
  animations[6].onfinish?.();
  expect(element.classList.contains('item__preview--fullscreen')).toBe(false);
  expect(element.style.transition).toBe('height 1s');
  expect(element.previousElementSibling).toBeNull();
});

it('中途切换为减少动态时，下一次点击直接结束动画并还原占位', async () => {
  const { animate, animations } = stubAnimate();
  const element = setupPreview();
  element.click();
  await nextFrame();
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  element.click();
  await nextFrame();

  expect(animate).toHaveBeenCalledTimes(2);
  expect(animations[0].cancel).toHaveBeenCalledOnce();
  expect(animations[1].cancel).toHaveBeenCalledOnce();
  expect(element.classList.contains('item__preview--fullscreen')).toBe(false);
  expect(element.style.transition).toBe('');
  expect(element.previousElementSibling).toBeNull();
});

it('首帧前卸载不会重新启动动画或留下占位', async () => {
  const { animate } = stubAnimate();
  const element = setupPreview();
  element.click();
  disposables.clear();
  await nextFrame();
  expect(animate).not.toHaveBeenCalled();
  expect(element.style.transition).toBe('');
  expect(element.previousElementSibling).toBeNull();
});
