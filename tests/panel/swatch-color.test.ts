import { disposePicker } from '@/panel/picker-popup';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { openSwatchColorPicker, themePrimaryHex } from '@/panel/swatch-color';

let anchor: HTMLButtonElement;

beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    fillStyle: '',
    clearRect: () => undefined,
    fillRect: () => undefined,
    getImageData: () => ({ data: [11, 87, 208, 255] }),
  } as unknown as CanvasRenderingContext2D);
  anchor = document.createElement('button');
  document.body.append(anchor);
});

afterEach(() => {
  disposePicker();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function mountPicker(value = 'theme') {
  const onChange = vi.fn();
  openSwatchColorPicker({
    title: '子弹线颜色',
    value,
    defaultValue: 'theme',
    labels: {
      primary: '主题主色',
      custom: '自定义',
      presets: ['蓝色', '紫色', '粉色', '橙色', '绿色', '红色'],
    },
    anchor,
    onChange,
  });
  const panel = document.querySelector<HTMLElement>('.theme-settings-swatch')!;
  return { panel, onChange };
}

describe('swatch-color 紧凑色板浮层', () => {
  it('themePrimaryHex 把解析主色读成 hex', () => {
    expect(themePrimaryHex()).toBe('#0b57d0');
  });

  it('优先从色块左侧弹出并垂直居中，窄屏居中兜底', () => {
    anchor.getBoundingClientRect = () => new DOMRect(1000, 400, 36, 36);
    const { panel } = mountPicker();
    Object.defineProperty(panel, 'offsetWidth', { value: 228, configurable: true });
    Object.defineProperty(panel, 'offsetHeight', { value: 97, configurable: true });
    window.dispatchEvent(new Event('resize'));
    // 左侧 left = 1000 - 8 - 228 = 764；top = 418 - 48.5 = 369.5 -> 370
    expect([panel.style.left, panel.style.top]).toEqual(['764px', '370px']);

    disposePicker();
    anchor.getBoundingClientRect = () => new DOMRect(20, 40, 36, 36);
    vi.stubGlobal('innerWidth', 600);
    vi.stubGlobal('innerHeight', 800);
    mountPicker();
    const narrow = document.querySelector<HTMLElement>('.theme-settings-swatch')!;
    Object.defineProperty(narrow, 'offsetWidth', { value: 228, configurable: true });
    Object.defineProperty(narrow, 'offsetHeight', { value: 97, configurable: true });
    window.dispatchEvent(new Event('resize'));
    // 左侧 20 - 8 - 228 < 8，右侧 56 + 8 + 228 放得下 → 右侧
    expect(narrow.style.left).toBe('64px');
  });

  it('默认主色高亮、点预设即改值、点主色回到 theme，无确定按钮', () => {
    const { panel, onChange } = mountPicker('theme');
    const dots = [...panel.querySelectorAll<HTMLButtonElement>('.theme-settings-swatch__dot')];
    expect(dots).toHaveLength(7);
    expect(dots[0].dataset.active).toBe('true');
    expect(panel.querySelector('.theme-settings-swatch__hex')?.getAttribute('value')).toBeNull();
    const hexInput = panel.querySelector<HTMLInputElement>('.theme-settings-swatch__hex')!;
    expect(hexInput.value).toBe('#0b57d0');
    hexInput.focus();
    hexInput.blur();
    expect(onChange).not.toHaveBeenCalled();
    expect([...panel.querySelectorAll('button')].every((b) => b.textContent === '')).toBe(true);

    dots[3].click();
    expect(onChange).toHaveBeenLastCalledWith('#d93d8b');
    expect(dots[3].dataset.active).toBe('true');
    expect(dots[0].dataset.active).toBe('false');
    expect(hexInput.value).toBe('#d93d8b');
    expect(panel.querySelector<HTMLElement>('.theme-settings-swatch__picker')?.dataset.active).toBe('false');

    dots[0].click();
    expect(onChange).toHaveBeenLastCalledWith('theme');
    expect(dots[0].dataset.active).toBe('true');
    expect(hexInput.value).toBe('#0b57d0');
  });

  it('hex 只在合法时实时生效，失焦回滚非法输入；自定义 hex 点亮取色圈', () => {
    const { panel, onChange } = mountPicker('#e91e63');
    const hexInput = panel.querySelector<HTMLInputElement>('.theme-settings-swatch__hex')!;
    const pickerWrap = panel.querySelector<HTMLElement>('.theme-settings-swatch__picker')!;
    expect(pickerWrap.dataset.active).toBe('true');

    onChange.mockClear();
    hexInput.value = '#e9';
    hexInput.dispatchEvent(new Event('input'));
    expect(onChange).not.toHaveBeenCalled();

    hexInput.value = '12ab56';
    hexInput.dispatchEvent(new Event('change'));
    expect(onChange).not.toHaveBeenCalled();
    expect(hexInput.value).toBe('#e91e63');

    const colorInput = panel.querySelector<HTMLInputElement>('input[type=color]')!;
    colorInput.value = '#22a06b';
    colorInput.dispatchEvent(new Event('input'));
    expect(onChange).toHaveBeenLastCalledWith('#22a06b');
    const dots = [...panel.querySelectorAll<HTMLElement>('.theme-settings-swatch__dot')];
    expect(dots.some((d) => d.dataset.active === 'true')).toBe(false);
    expect(pickerWrap.dataset.active).toBe('true');
  });

  it('外部点击/Escape 关闭并把焦点还给锚点；disposePicker 能回收它', () => {
    const { panel } = mountPicker();
    expect(document.querySelectorAll('.theme-settings-swatch')).toHaveLength(1);

    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(document.querySelector('.theme-settings-swatch')).toBeNull();
    expect(document.getElementById('theme-settings-swatch-style')).toBeNull();

    mountPicker();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(document.querySelector('.theme-settings-swatch')).toBeNull();
    expect(document.activeElement).toBe(anchor);

    openSwatchColorPicker({
      title: 'x',
      value: 'theme',
      defaultValue: 'theme',
      labels: { primary: '主色', custom: '自定义', presets: ['', '', '', '', '', ''] },
      anchor,
      onChange: () => undefined,
    });
    expect(panel.isConnected).toBe(false);
    expect(document.querySelector('.theme-settings-swatch')).not.toBeNull();
    disposePicker();
    expect(document.querySelector('.theme-settings-swatch')).toBeNull();
    disposePicker();
  });
});
