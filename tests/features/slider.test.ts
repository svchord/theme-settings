import { describe, expect, it } from 'vitest';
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
    expect(first?.classList.contains('rc-slider--enhanced')).toBe(true);
    expect(document.querySelectorAll('.rc-slider-thumb-visual')).toHaveLength(2);

    if (!first) throw new Error('missing slider');
    first.value = '72';
    first.dispatchEvent(new Event('input', { bubbles: true }));
    expect(first.style.getPropertyValue('--slider-ratio')).toBe('1.0000');
    cleanup?.();
    expect(first.style.getPropertyValue('--slider-ratio')).toBe('');
    expect(first.classList.contains('rc-slider--enhanced')).toBe(false);
    expect(document.querySelectorAll('.rc-slider-thumb-visual')).toHaveLength(0);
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
    expect(input.classList.contains('rc-slider--enhanced')).toBe(false);

    values['slider-enhanced'] = true;
    document.documentElement.setAttribute('data-rc-slider', 'on');
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        expect(input.style.getPropertyValue('--slider-ratio')).toBe('0.5000');
        expect(input.classList.contains('rc-slider--enhanced')).toBe(true);
        values['slider-enhanced'] = false;
        document.documentElement.setAttribute('data-rc-slider', 'off');
        setTimeout(() => {
          expect(input.style.getPropertyValue('--slider-ratio')).toBe('');
          expect(input.classList.contains('rc-slider--enhanced')).toBe(false);
          cleanup?.();
          resolve();
        }, 16);
      }, 16);
    });
  });
});
