import { afterEach, describe, expect, it, vi } from 'vitest';
import { disposeColorPicker, openColorPicker } from '@/panel/color-panel';
import { SettingPanel } from '@/panel/panel';
import { dialogInstances } from '../mocks/siyuan';

afterEach(() => {
  document.documentElement.removeAttribute('data-frontend');
  dialogInstances.length = 0;
  disposeColorPicker();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('openColorPicker', () => {
  it('按未缩放尺寸在色块侧边展开，贴边时避让，窄屏居中', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    vi.stubGlobal('innerWidth', 1024);
    vi.stubGlobal('innerHeight', 768);
    const bounds = vi.spyOn(anchor, 'getBoundingClientRect');
    bounds.mockReturnValue(new DOMRect(800, 360, 36, 36));
    openColorPicker({
      title: '种子色',
      value: '#0b57d0',
      defaultValue: '#0b57d0',
      anchor,
      t: (key) => key,
      onChange: vi.fn(),
    });
    const panel = document.querySelector<HTMLElement>('.theme-settings-color-panel')!;
    Object.defineProperties(panel, { offsetWidth: { value: 300 }, offsetHeight: { value: 480 } });
    const position = () => {
      window.dispatchEvent(new Event('resize'));
      return [panel.style.left, panel.style.top];
    };
    expect(position()).toEqual(['492px', '138px']);
    bounds.mockReturnValue(new DOMRect(20, 10, 36, 36));
    expect(position()).toEqual(['64px', '8px']);
    bounds.mockReturnValue(new DOMRect(20, 700, 36, 36));
    document.body.dispatchEvent(new Event('scroll'));
    expect(panel.style.top).toBe('280px');
    vi.stubGlobal('innerWidth', 360);
    expect(position()).toEqual(['30px', '144px']);
  });

  it('Tab 在浮层内循环，Esc 返回色块，无编辑不通知改值', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const onChange = vi.fn();
    openColorPicker({ title: '种子色', value: '#0b57d0', defaultValue: '#0b57d0', anchor, t: (key) => key, onChange });
    const panel = document.querySelector('.theme-settings-color-panel')!;
    const press = (key: string, shiftKey = false) =>
      document.activeElement!.dispatchEvent(
        new KeyboardEvent('keydown', { key, shiftKey, bubbles: true, cancelable: true })
      );
    expect(document.activeElement).toBe(panel);
    press('Tab', true);
    expect(document.activeElement).toBe(panel.querySelector('.b3-button:last-child'));
    press('Tab');
    expect(document.activeElement).toBe(panel.querySelector('input[type=text]'));
    press('Tab');
    press('Tab');
    expect(document.activeElement).toBe(panel.querySelector('.b3-slider'));
    press('Escape');
    expect(document.activeElement).toBe(anchor);
    expect(onChange).not.toHaveBeenCalled();
    expect(press('Tab')).toBe(true);
  });
  it('关闭和立即重开取色器时按当前帧衔接并清除旧节点', () => {
    const anchor = document.createElement('button');
    document.body.append(anchor);
    const open = () =>
      openColorPicker({
        title: '色板',
        value: '#0b57d0',
        defaultValue: '#0b57d0',
        anchor,
        t: (key) => key,
        onChange: vi.fn(),
      });
    open();
    const panel = document.querySelector<HTMLElement>('.theme-settings-color-panel')!;
    panel.style.scale = '0.88';
    panel.style.opacity = '0.6';
    panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(panel.style.getPropertyValue('--ts-from-scale')).toBe('0.88');
    expect(panel.style.getPropertyValue('--ts-from-opacity')).toBe('0.6');
    panel.style.scale = '0.85';
    panel.style.opacity = '0.3';
    open();
    expect(panel.isConnected).toBe(false);
    const next = document.querySelector<HTMLElement>('.theme-settings-color-panel')!;
    expect(next.style.getPropertyValue('--ts-from-scale')).toBe('0.85');
    expect(next.style.getPropertyValue('--ts-from-opacity')).toBe('0.3');
  });

  it('关闭宿主面板立即清除浮层和键盘监听', () => {
    const anchor = document.createElement('button');
    document.documentElement.setAttribute('data-frontend', 'desktop');
    const settings = new SettingPanel({ title: '设置' });
    settings.setTabs([{ id: 'main', title: 'Main', groups: [{ items: [anchor] }] }]);
    settings.open();
    openColorPicker({
      title: '种子色',
      value: '#0b57d0',
      defaultValue: '#0b57d0',
      anchor,
      t: (key) => key,
      onChange: vi.fn(),
    });
    expect(document.querySelector('.theme-settings-color-panel')).not.toBeNull();
    dialogInstances[0].destroy();
    expect(settings.isOpen()).toBe(false);
    expect(document.querySelector('.theme-settings-color-panel, #theme-settings-color-style')).toBeNull();
    expect(window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', cancelable: true }))).toBe(true);
  });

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
    expect(first.step).toBe('0.1');
    const spectra = inputs.map((input) => input.parentElement!.nextElementSibling as HTMLElement);
    for (const bar of spectra) {
      expect(bar.classList.contains('theme-settings-color-panel__spectrum')).toBe(true);
      expect(bar.style.backgroundImage).toContain('linear-gradient');
    }
    const before = spectra.map((bar) => bar.style.backgroundImage);
    first.value = '300';
    first.dispatchEvent(new Event('input', { bubbles: true }));
    expect(changes.at(-1)).toBe('#6d44c7');
    expect(spectra[0].style.backgroundImage).toBe(before[0]);
    expect(spectra[1].style.backgroundImage).not.toBe(before[1]);
    expect(spectra[2].style.backgroundImage).toBe(before[2]);
    const hex = panel!.querySelector<HTMLInputElement>('input[type=text]')!;
    hex.value = '#410606';
    hex.dispatchEvent(new Event('input'));
    expect(changes.at(-1)).toBe('#410606');
    panel!.querySelector<HTMLElement>('.b3-button--text')!.click();
    expect(changes.at(-1)).toBe('#0b57d0');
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

    const panel = document.querySelector<HTMLElement>('.theme-settings-color-panel');
    expect(panel?.style.zIndex).toBe('42');
    // 计数同步推进，之后打开的弹窗才会排在本面板之上。
    expect(siyuan.zIndex).toBe(42);

    panel?.querySelector<HTMLElement>('.b3-button:not(.b3-button--text)')?.click();
  });
});
