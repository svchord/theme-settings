import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSettingRows } from '@/panel/rows';
import { disposeColorPicker } from '@/panel/color-panel';
import { disposeSwatchColorPicker } from '@/panel/swatch-color';
import { allItems, parseThemeConfig } from '@/config/parse';
import { defaultValues } from '@/store';
import { loadConfig, wrap } from '../fixtures';
import { m3SchemeRoles } from '@/features/m3-palette';

describe('createSettingRows', () => {
  const config = loadConfig();

  it('每条配置项生成一行控件', () => {
    const handle = createSettingRows({
      env: {},
      config,
      items: allItems(config),
      values: defaultValues(config),
      lang: 'zh-CN',
      t: (key) => key,
      onChange: () => undefined,
    });
    expect(handle.elements.length).toBe(allItems(config).length);
    expect(handle.elements.every((element) => element.classList.contains('config-item'))).toBe(true);
  });

  it('控件初值与变更回调正确', () => {
    const changes: Array<[string, unknown]> = [];
    const handle = createSettingRows({
      env: {},
      config,
      items: allItems(config),
      values: { ...defaultValues(config), density: 'compact', motion: false },
      lang: 'zh-CN',
      t: (key) => key,
      onChange: (id, value) => changes.push([id, value]),
    });

    const select = handle.elements[0].querySelector('select') as HTMLSelectElement;
    expect(select.value).toBe('compact');
    select.value = 'comfortable';
    select.dispatchEvent(new Event('change'));
    expect(changes).toContainEqual(['density', 'comfortable']);

    const toggle = handle.elements[1].querySelector('input') as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    expect(changes).toContainEqual(['motion', true]);
  });

  it('update 会同步 showWhen 的显隐', () => {
    const handle = createSettingRows({
      env: {},
      config,
      items: allItems(config),
      values: defaultValues(config),
      lang: 'zh-CN',
      t: (key) => key,
      onChange: () => undefined,
    });
    handle.update({ ...defaultValues(config), density: 'compact' });
    expect(handle.elements[2].classList.contains('fn__none')).toBe(false);
    handle.update({ ...defaultValues(config), density: 'comfortable' });
    expect(handle.elements[2].classList.contains('fn__none')).toBe(true);
  });

  it('disabledWhen 命中时行保留、控件禁用并显示原因', () => {
    const { config: cfg } = parseThemeConfig(
      wrap([
        {
          id: 'merge',
          type: 'switch',
          title: 'Merge',
          default: false,
          apply: { kind: 'attribute', name: 'data-merge' },
        },
        {
          id: 'style',
          type: 'select',
          title: 'Style',
          default: 'chrome',
          options: [{ value: 'chrome', label: 'Chrome' }],
          disabledWhen: { when: { merge: false }, reason: '需要开启融合' },
          apply: { kind: 'attribute', name: 'data-style' },
        },
      ])
    );
    const handle = createSettingRows({
      env: {},
      config: cfg!,
      items: allItems(cfg!),
      values: { merge: false },
      lang: 'zh-CN',
      t: (key) => key,
      onChange: () => undefined,
    });

    const row = handle.elements[1];
    const select = row.querySelector('select') as HTMLSelectElement;
    expect(row.classList.contains('fn__none')).toBe(false);
    expect(row.classList.contains('config-item--disabled')).toBe(true);
    expect(select.disabled).toBe(true);
    expect(row.textContent).toContain('需要开启融合');

    handle.update({ merge: true });
    expect(row.classList.contains('config-item--disabled')).toBe(false);
    expect(select.disabled).toBe(false);
    expect(row.textContent).not.toContain('需要开启融合');
  });

  afterEach(() => {
    disposeColorPicker();
    disposeSwatchColorPicker();
    vi.restoreAllMocks();
  });

  it('color 的 variable 目标进紧凑色板浮层，palette 种子色仍走 HCT 弹窗', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      fillStyle: '',
      clearRect: () => undefined,
      fillRect: () => undefined,
      getImageData: () => ({ data: [11, 87, 208, 255] }),
    } as unknown as CanvasRenderingContext2D);

    const { config: cfg } = parseThemeConfig(
      wrap([
        {
          id: 'lineColor',
          type: 'color',
          title: 'Line color',
          default: 'theme',
          apply: { kind: 'variable', name: '--ts-bullet-line-color' },
        },
        {
          id: 'seed',
          type: 'color',
          title: 'Seed',
          default: '#123456',
          apply: { kind: 'palette', generator: 'm3' },
        },
      ])
    );
    const changes: Array<[string, string]> = [];
    const handle = createSettingRows({
      env: {},
      config: cfg!,
      items: allItems(cfg!),
      values: defaultValues(cfg!),
      lang: 'zh-CN',
      t: (key) => key,
      onChange: (id, value) => changes.push([id, String(value)]),
    });

    const swatch = handle.elements[0].querySelector('button.theme-settings-color') as HTMLButtonElement;
    // 'theme' 态直接走 CSS 变量，不插探针调 getComputedStyle（避免每次行同步强制全文档样式重算）
    expect(swatch.style.backgroundColor).toBe('var(--b3-theme-primary)');

    swatch.click();
    const pop = document.querySelector('.theme-settings-swatch')!;
    expect(pop).not.toBeNull();
    expect(document.querySelector('.theme-settings-color-panel')).toBeNull();

    pop.querySelectorAll<HTMLButtonElement>('.theme-settings-swatch__dot')[1].click();
    expect(changes).toEqual([['lineColor', '#3575f0']]);

    handle.update({ lineColor: '#3575f0', seed: '#123456' });
    expect(swatch.style.backgroundColor).toBe('rgb(53, 117, 240)');

    pop.querySelectorAll<HTMLButtonElement>('.theme-settings-swatch__dot')[0].click();
    expect(changes.at(-1)).toEqual(['lineColor', 'theme']);
    handle.update({ lineColor: 'theme', seed: '#123456' });
    expect(swatch.style.backgroundColor).toBe('var(--b3-theme-primary)');
    disposeSwatchColorPicker();

    const seedBtn = handle.elements[1].querySelector('button') as HTMLButtonElement;
    seedBtn.click();
    expect(document.querySelector('.theme-settings-color-panel__sliders')).not.toBeNull();
  });

  it('palette 种子色把 schemeFrom 当前生效风格传给色板预览', () => {
    const { config: cfg } = parseThemeConfig(
      wrap([
        {
          id: 'colorScheme',
          type: 'select',
          title: 'Style',
          default: 'tonal-spot',
          options: [
            { value: 'tonal-spot', label: 'Tonal spot' },
            { value: 'expressive', label: 'Expressive' },
          ],
        },
        {
          id: 'seed',
          type: 'color',
          title: 'Seed',
          default: '#0b57d0',
          apply: { kind: 'palette', generator: 'm3', schemeFrom: 'colorScheme' },
        },
      ])
    );
    const initialValues = { ...defaultValues(cfg!), colorScheme: 'tonal-spot' };
    const handle = createSettingRows({
      env: {},
      config: cfg!,
      items: allItems(cfg!),
      values: initialValues,
      lang: 'zh-CN',
      t: (key) => key,
      onChange: () => undefined,
    });
    // 模拟 session.setValue 不可变替换 values 后同步行状态
    handle.update({ ...initialValues, colorScheme: 'expressive' });
    handle.elements[1].querySelector('button')!.click();
    const primary = document.querySelector<HTMLElement>(
      '.theme-settings-color-panel__swatch-card[data-role="primary"]'
    )!;
    expect(primary.title.endsWith(m3SchemeRoles('#0b57d0', 'expressive', false).primary)).toBe(true);
  });
});
