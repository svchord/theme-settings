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
    /* 退场动画期间节点还挂着，由 animationend / 兜底定时器摘掉。 */
    expect(panel?.classList.contains('theme-settings-color-panel--closing')).toBe(true);
  });

  it('层级跟随宿主的递增计数，不能写死被之后打开的弹窗盖住', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    // 宿主每开一个弹窗取 ++siyuan.zIndex，计数会一路涨到写死的 30 以上。
    const siyuan = { zIndex: 41 };
    Object.defineProperty(window, 'siyuan', { value: siyuan, configurable: true, writable: true });

    openColorPicker({
      title: '种子色',
      value: '#0b57d0',
      defaultValue: '#0b57d0',
      anchor,
      t: (key) => key,
      onChange: () => {},
    });

    /* 上一个用例的面板可能还在退场动画里，取最后一个才是本次打开的。 */
    const panels = document.querySelectorAll<HTMLElement>('.theme-settings-color-panel');
    const panel = panels[panels.length - 1];
    expect(panel?.style.zIndex).toBe('42');
    // 计数同步推进，之后打开的弹窗才会排在本面板之上。
    expect(siyuan.zIndex).toBe(42);

    panel?.querySelector<HTMLElement>('.b3-button:not(.b3-button--text)')?.click();
  });
});
