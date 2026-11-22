import { describe, expect, it } from 'vitest';
import { VARS_CHANGED_EVENT } from '@/apply/applier';
import type { ThemeConfig } from '@/config/types';
import { sliderFeature } from '@/features/slider';

const config: ThemeConfig = { tabs: [], texts: {} };

function mount(enabled = true) {
  const controller = new AbortController();
  const cleanup = sliderFeature.mount({
    root: document.documentElement,
    config,
    options: {},
    getValues: () => ({ 'slider-enhanced': enabled }),
    signal: controller.signal,
  });
  return { controller, cleanup };
}

describe('sliderFeature', () => {
  it('按原生 value 写入 --slider-ratio，并在 input 时更新', () => {
    document.body.innerHTML =
      '<input class="b3-slider" type="range" min="9" max="72" value="16"><input class="b3-slider" type="range" min="0" max="100" value="50">';
    const { cleanup } = mount();
    const [first, second] = document.querySelectorAll<HTMLInputElement>('.b3-slider');

    expect(first?.style.getPropertyValue('--slider-ratio')).toBe((7 / 63).toFixed(4));
    expect(second?.style.getPropertyValue('--slider-ratio')).toBe('0.5000');
    expect(first?.classList.contains('theme-slider--enhanced')).toBe(true);
    expect(document.querySelectorAll('.theme-slider-thumb-visual')).toHaveLength(2);

    if (!first) throw new Error('missing slider');
    first.value = '72';
    first.dispatchEvent(new Event('input', { bubbles: true }));
    expect(first.style.getPropertyValue('--slider-ratio')).toBe('1.0000');
    cleanup?.();
    expect(first.style.getPropertyValue('--slider-ratio')).toBe('');
    expect(first.classList.contains('theme-slider--enhanced')).toBe(false);
    expect(document.querySelectorAll('.theme-slider-thumb-visual')).toHaveLength(0);
  });

  it('任一滑块输入后，其余滑块的 thumb 颜色也会重读', () => {
    document.body.innerHTML =
      '<input class="b3-slider" type="range" min="0" max="10" value="5" style="color: rgb(1, 2, 3)">' +
      '<input class="b3-slider" type="range" min="0" max="10" value="5" style="color: rgb(1, 2, 3)">';
    const { cleanup } = mount();
    const [first, second] = document.querySelectorAll<HTMLInputElement>('.b3-slider');
    const spans = [...document.querySelectorAll<HTMLElement>('.theme-slider-thumb-visual')];
    if (!first || !second) throw new Error('missing sliders');

    // 面板在 input 之后才写调色板；第二个滑块的颜色要在下一拍被重读。
    second.style.color = 'rgb(9, 9, 9)';
    first.dispatchEvent(new Event('input', { bubbles: true }));
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        expect(spans[1]?.style.backgroundColor).toBe('rgb(9, 9, 9)');
        cleanup?.();
        resolve();
      }, 16);
    });
  });

  it('变量重写后重读计算颜色，装饰 thumb 跟随换色', () => {
    document.body.innerHTML =
      '<div class="config-range__desktop b3-tooltips" aria-label="5"><input class="b3-slider" type="range" min="0" max="10" value="5" style="color: rgb(1, 2, 3)"></div>';
    const { cleanup } = mount();
    const input = document.querySelector<HTMLInputElement>('.b3-slider');
    if (!input) throw new Error('missing slider');
    const span = document.querySelector<HTMLElement>('.theme-slider-thumb-visual');
    if (!span) throw new Error('missing visual');
    expect(span.style.backgroundColor).toBe('rgb(1, 2, 3)');

    // 换种子色只重写变量样式表，不改滑块属性；颜色必须靠广播事件重读。
    input.style.color = 'rgb(4, 5, 6)';
    document.dispatchEvent(new CustomEvent(VARS_CHANGED_EVENT));
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        expect(span.style.backgroundColor).toBe('rgb(4, 5, 6)');
        cleanup?.();
        resolve();
      }, 16);
    });
  });

  it('关闭时不写内联变量，开启后补写', () => {
    document.body.innerHTML = '<input class="b3-slider" type="range" min="0" max="10" value="5">';
    const values: Record<string, boolean> = { 'slider-enhanced': false };
    const controller = new AbortController();
    const cleanup = sliderFeature.mount({
      root: document.documentElement,
      config,
      options: {},
      getValues: () => values,
      signal: controller.signal,
    });
    const input = document.querySelector<HTMLInputElement>('.b3-slider');
    if (!input) throw new Error('missing slider');
    expect(input.style.getPropertyValue('--slider-ratio')).toBe('');
    expect(input.classList.contains('theme-slider--enhanced')).toBe(false);

    values['slider-enhanced'] = true;
    document.documentElement.setAttribute('data-theme-slider', 'on');
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        expect(input.style.getPropertyValue('--slider-ratio')).toBe('0.5000');
        expect(input.classList.contains('theme-slider--enhanced')).toBe(true);
        values['slider-enhanced'] = false;
        document.documentElement.setAttribute('data-theme-slider', 'off');
        setTimeout(() => {
          expect(input.style.getPropertyValue('--slider-ratio')).toBe('');
          expect(input.classList.contains('theme-slider--enhanced')).toBe(false);
          cleanup?.();
          resolve();
        }, 16);
      }, 16);
    });
  });
});
