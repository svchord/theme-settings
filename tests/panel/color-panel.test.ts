import { describe, expect, it } from 'vitest';
import { openColorPicker } from '@/panel/color-panel';

describe('openColorPicker', () => {
  it('滑杆复用宿主 .b3-slider，当前值维护在容器的 aria-label 上', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const changes: string[] = [];
    openColorPicker({
      title: '种子色',
      value: '#0b57d0',
      defaultValue: '#0b57d0',
      anchor,
      t: (key) => key,
      onChange: (value) => changes.push(value),
    });

    const panel = document.querySelector<HTMLElement>('.theme-settings-color-panel');
    const inputs = Array.from(panel?.querySelectorAll<HTMLInputElement>('.b3-slider') ?? []);
    expect(inputs).toHaveLength(3);
    for (const input of inputs) {
      // 与宿主 .config-item .config-range__desktop 对齐：wrapper 类与 input 的 fn__size200。
      expect(input.parentElement?.classList.contains('config-range__desktop')).toBe(true);
      expect(input.parentElement?.classList.contains('b3-tooltips')).toBe(true);
      expect(input.classList.contains('fn__size200')).toBe(true);
      expect(input.parentElement?.getAttribute('aria-label')).toBe(input.value);
    }

    const first = inputs[0];
    if (!first) throw new Error('missing slider');
    first.value = '180';
    first.dispatchEvent(new Event('input', { bubbles: true }));
    expect(first.parentElement?.getAttribute('aria-label')).toBe('180');
    expect(changes.length).toBeGreaterThan(0);

    panel?.querySelector<HTMLElement>('.b3-button:not(.b3-button--text)')?.click();
    expect(document.querySelector('.theme-settings-color-panel')).toBeNull();
  });
});
