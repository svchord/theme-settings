import { disposePicker } from '@/panel/picker-popup';
import { allItems } from '@/config/items';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSettingRows } from '@/panel/rows';
import { parseThemeConfig } from '@/config/parse';
import { themeValues } from '@/store';
import { loadConfig, wrap } from '../fixtures';
import { m3SchemeRoles } from '@/features/m3-palette';
import { themeFixture } from '../config/theme-fixture';

describe('createSettingRows', () => {
  const config = loadConfig();

  it('禁用条件可读取自身和显隐依赖自身的下游项', () => {
    const { config, warnings } = parseThemeConfig(
      wrap([
        { id: 'a', type: 'switch', title: 'A', default: true, disabledWhen: { when: { b: true }, reason: '先关 B' } },
        { id: 'b', type: 'switch', title: 'B', default: true, showWhen: { a: true } },
        { id: 'c', type: 'switch', title: 'C', default: true, disabledWhen: { when: { c: true }, reason: '锁定' } },
      ])
    );
    expect(warnings).toEqual([]);
    const rows = createSettingRows({
      config: config!,
      items: allItems(config!),
      values: {},
      env: {},
      lang: 'zh-CN',
      t: (k) => k,
      onChange: vi.fn(),
    });
    const controls = rows.elements.map((row) => row.querySelector('input')!);
    expect(controls.map((el) => el.disabled)).toEqual([true, false, true]);
    rows.update({ b: false, c: false });
    expect(controls.every((el) => !el.disabled)).toBe(true);
  });

  it('普通开关、下拉和颜色被强制时不可编辑，条件解除后恢复原值', () => {
    const when = { 'env.themeMode': 'dark' };
    const { config } = parseThemeConfig(
      wrap([
        { id: 'a', type: 'switch', title: 'A', default: true, force: { when, value: false } },
        {
          id: 'b',
          type: 'select',
          title: 'B',
          default: 'x',
          options: [{ value: 'x' }, { value: 'y' }],
          force: { when, value: 'y' },
        },
        {
          id: 'c',
          type: 'color',
          title: 'C',
          default: 'theme',
          apply: { kind: 'variable', name: '--color' },
          force: { when, value: '#123456' },
        },
      ])
    );
    const onChange = vi.fn();
    const rows = createSettingRows({
      config: config!,
      items: allItems(config!),
      values: {},
      env: when,
      lang: 'zh-CN',
      t: (k) => k,
      onChange,
    });
    const controls = rows.elements.map((row) =>
      row.querySelector<HTMLInputElement | HTMLButtonElement | HTMLSelectElement>('input,select,button')!
    );
    expect(controls.every((el) => el.disabled)).toBe(true);
    controls[0].click();
    expect(onChange).not.toHaveBeenCalled();
    expect(controls[1].textContent).toContain('y');
    rows.update({}, { 'env.themeMode': 'light' });
    expect(controls.every((el) => !el.disabled)).toBe(true);
    expect(controls[1].textContent).toContain('x');
  });

  it('每条配置项生成一行控件', () => {
    const handle = createSettingRows({
      env: {},
      config,
      items: allItems(config),
      values: themeValues({}, null, config),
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
      values: { ...themeValues({}, null, config), density: 'compact', motion: false },
      lang: 'zh-CN',
      t: (key) => key,
      onChange: (id, value) => changes.push([id, value]),
    });

    const select = handle.elements[0].querySelector<HTMLButtonElement>('.theme-select-trigger')!;
    document.body.append(handle.elements[0]);
    expect(select.textContent).toContain('Compact');
    select.click();
    document.querySelector<HTMLButtonElement>('.theme-select-menu [data-value="comfortable"]')!.click();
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
      values: themeValues({}, null, config),
      lang: 'zh-CN',
      t: (key) => key,
      onChange: () => undefined,
    });
    handle.update({ ...themeValues({}, null, config), density: 'compact' });
    expect(handle.elements[2].classList.contains('fn__none')).toBe(false);
    handle.update({ ...themeValues({}, null, config), density: 'comfortable' });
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
    const select = row.querySelector<HTMLButtonElement>('.theme-select-trigger')!;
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
    disposePicker();
    vi.restoreAllMocks();
  });

  it.each(['colorScheme', 'indirect'])('种子显隐依赖风格时不能内嵌，保留独立入口，依赖 %s', (id) => {
    const [seed, style] = parseThemeConfig(themeFixture).config!.tabs[0].groups[0].items;
    const { config, warnings } = parseThemeConfig(
      wrap([
        { ...seed, showWhen: id === 'indirect' ? { indirect: true } : { colorScheme: 'neutral' } },
        { ...style, showWhen: undefined },
        { id: 'indirect', type: 'switch', title: 'Indirect', default: true, showWhen: { colorScheme: 'neutral' } },
      ])
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('schemeFrom');
    expect(allItems(config!)[0].apply).not.toHaveProperty('schemeFrom');
    const rows = createSettingRows({
      config: config!,
      items: allItems(config!),
      env: {},
      values: {},
      lang: 'zh-CN',
      t: (k) => k,
      onChange: vi.fn(),
    });
    expect(rows.elements[0].classList.contains('fn__none')).toBe(true);
    expect(rows.elements[1].querySelector('.theme-select-trigger')).not.toBeNull();
    expect(rows.elements[1].classList.contains('fn__none')).toBe(false);
    rows.update({ colorScheme: 'neutral' });
    expect(rows.elements[0].classList.contains('fn__none')).toBe(false);
  });

  it.each(['force', 'empty'])('内嵌风格按规则锁定种子，保留用户原值 %s', (mode) => {
    const [seed, style] = parseThemeConfig(themeFixture).config!.tabs[0].groups[0].items;
    const when = { colorScheme: 'gm3' };
    const { config } = parseThemeConfig(
      wrap([
        {
          ...seed,
          showWhen: undefined,
          force: mode === 'force' ? { when, value: '#0b57d0' } : undefined,
          disabledWhen: mode === 'empty' ? { when, reason: { default: '' } } : undefined,
        },
        { ...style, showWhen: undefined },
      ])
    );
    const onChange = vi.fn();
    const rows = createSettingRows({
      config: config!,
      items: allItems(config!),
      env: {},
      values: { seed: '#445566' },
      lang: 'zh-CN',
      t: (k) => k,
      onChange,
    });
    rows.elements[0].querySelector('button')!.click();
    const input = document.querySelector<HTMLInputElement>('.theme-settings-color-panel input[type=range]')!;
    expect(input.disabled).toBe(true);
    input.dispatchEvent(new Event('input'));
    expect(onChange).not.toHaveBeenCalled();
    rows.update({ seed: '#445566', colorScheme: 'neutral' });
    expect(input.disabled).toBe(false);
    expect(document.querySelector('.theme-settings-color-panel__hero-hex')?.textContent).toBe('#445566');
  });

  it.each(['style', 'seed', 'lock'])('拖动时外部更新 %s，只有切换动态风格保留预览', (change) => {
    const { config } = parseThemeConfig(themeFixture);
    const onChange = vi.fn();
    const values = { seed: '#123456', colorScheme: 'neutral' };
    const rows = createSettingRows({
      config: config!,
      items: config!.tabs[0].groups[0].items,
      env: {},
      values,
      lang: 'zh-CN',
      t: (k) => k,
      onChange,
    });
    rows.elements[0].querySelector('button')!.click();
    const input = document.querySelector<HTMLInputElement>('.theme-settings-color-panel input[type=range]')!;
    input.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 }));
    input.value = '40';
    input.dispatchEvent(new Event('input', { bubbles: true }));
    expect(onChange).not.toHaveBeenCalled();
    rows.update({
      seed: change === 'seed' ? '#654321' : values.seed,
      colorScheme: change === 'lock' ? 'gm3' : 'expressive',
    });
    const hex = document.querySelector('.theme-settings-color-panel__hero-hex')!.textContent;
    expect(hex).toBe(change === 'lock' ? '#0b57d0' : change === 'seed' ? '#654321' : '#b44916');
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
    if (change === 'style') {
      expect(onChange).toHaveBeenCalledExactlyOnceWith('seed', '#b44916');
      expect(document.querySelector<HTMLElement>('[data-role=primary]')!.title).toBe(
        m3SchemeRoles('#b44916', 'expressive', false).primary
      );
    } else expect(onChange).not.toHaveBeenCalled();
  });

  it('固定 hex 默认色按真实默认色绘制，预设去重且跟随外部更新', () => {
    const { config } = parseThemeConfig(
      wrap([
        { id: 'ink', type: 'color', title: 'Ink', default: '#3575f0', apply: { kind: 'variable', name: '--test-ink' } },
      ])
    );
    const onChange = vi.fn();
    const rows = createSettingRows({
      config: config!,
      items: allItems(config!),
      env: {},
      values: {},
      lang: 'zh-CN',
      t: () => '重置',
      onChange,
    });
    const swatch = rows.elements[0].querySelector('button')!;
    expect(swatch.style.backgroundColor).toBe('rgb(53, 117, 240)');
    swatch.click();
    const panel = document.querySelector('.theme-settings-swatch')!;
    expect(panel.querySelectorAll('.theme-settings-swatch__dot')).toHaveLength(6);
    expect(panel.querySelectorAll('[data-active=true]')).toHaveLength(1);
    expect(panel.querySelector('button')?.title).toBe('重置');
    rows.update({ ink: '#cc0000' });
    expect(panel.querySelector<HTMLInputElement>('input[type=text]')?.value).toBe('#cc0000');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('内嵌的风格项仍响应自己的可见与禁用条件', () => {
    const { config } = parseThemeConfig(
      wrap([
        { id: 'visible', type: 'switch', title: 'Visible', default: true },
        { id: 'lock', type: 'switch', title: 'Lock', default: false },
        {
          id: 'scheme',
          type: 'select',
          title: 'Scheme',
          default: 'neutral',
          options: [{ value: 'neutral' }],
          showWhen: { visible: true },
          disabledWhen: { when: { lock: true }, reason: '暂不可切换' },
        },
        {
          id: 'seed',
          type: 'color',
          title: 'Seed',
          default: '#123456',
          apply: { kind: 'palette', generator: 'm3', schemeFrom: 'scheme' },
        },
      ])
    );
    const rows = createSettingRows({
      config: config!,
      items: allItems(config!),
      env: {},
      values: {},
      lang: 'zh-CN',
      t: (k) => k,
      onChange: vi.fn(),
    });
    rows.elements.at(-1)!.querySelector('button')!.click();
    const trigger = document.querySelector<HTMLButtonElement>('.theme-settings-color-panel .theme-select-trigger')!;
    expect(trigger.disabled).toBe(false);
    trigger.click();
    rows.update({ lock: true });
    expect(trigger.disabled).toBe(true);
    expect(trigger.title).toBe('暂不可切换');
    expect(document.querySelector('[role=listbox]')).toBeNull();
    rows.update({ visible: false });
    expect(trigger.hidden).toBe(true);
    rows.update({});
    expect(trigger.hidden || trigger.disabled).toBe(false);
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
      values: themeValues({}, null, cfg!),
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
    disposePicker();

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
    const initialValues = { ...themeValues({}, null, cfg!), colorScheme: 'tonal-spot' };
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
    handle.elements[0].querySelector('button')!.click();
    const primary = document.querySelector<HTMLElement>(
      '.theme-settings-color-panel__swatch-card[data-role="primary"]'
    )!;
    expect(primary.title).toBe(m3SchemeRoles('#0b57d0', 'expressive', false).primary);
    handle.update({ ...initialValues, seed: '#abcdef' });
    expect(primary.title).toBe(m3SchemeRoles('#abcdef', 'tonal-spot', false).primary);
    document.documentElement.setAttribute('data-theme-mode', 'dark');
    try {
      handle.update({ ...initialValues, seed: '#abcdef' }, { 'env.themeMode': 'dark' });
      expect(primary.title).toBe(m3SchemeRoles('#abcdef', 'tonal-spot', true).primary);
    } finally {
      document.documentElement.removeAttribute('data-theme-mode');
    }
  });

  it('non-M3 设计语言下设置行的 select 改用宿主原生控件并跳过增强', () => {
    const changes: Array<[string, unknown]> = [];
    const { config: cfg } = parseThemeConfig(themeFixture);
    const values = { ...themeValues({}, null, cfg), style: 'fluent' };
    const handle = createSettingRows({
      env: {},
      config: cfg!,
      items: allItems(cfg!),
      values,
      lang: 'zh-CN',
      t: (key) => key,
      onChange: (id, value) => changes.push([id, value]),
    });
    const native = handle.elements
      .map((row) => row.querySelector<HTMLSelectElement>('select.b3-select[aria-label="Style"]'))
      .find(Boolean)!;
    expect(native).not.toBeNull();
    expect(native.hasAttribute('data-theme-select-skip')).toBe(true);
    expect(native.value).toBe('fluent');
    expect(handle.elements.some((row) => row.querySelector('.theme-select-trigger[aria-label="Style"]'))).toBe(false);
    native.value = 'm3';
    native.dispatchEvent(new Event('change', { bubbles: true }));
    expect(changes).toEqual([['style', 'm3']]);
    handle.destroy?.();
  });

  it('select 只合并连续同名分组，按声明顺序显示，未分组选项保持顶层', () => {
    const { config: cfg } = parseThemeConfig(
      wrap([
        {
          id: 'style',
          type: 'select',
          title: 'Style',
          default: 'a',
          options: [
            { value: 'a', label: 'A', group: '动态' },
            { value: 'a2', label: 'A2', group: '动态' },
            { value: 'b', label: 'B', group: '预设' },
            { value: 'c', label: 'C', group: '动态' },
            { value: 'd', label: 'D' },
          ],
        },
      ])
    );
    const handle = createSettingRows({
      env: {},
      config: cfg!,
      items: allItems(cfg!),
      values: {},
      lang: 'zh-CN',
      t: (key) => key,
      onChange: () => undefined,
    });
    const select = handle.elements[0].querySelector<HTMLButtonElement>('.theme-select-trigger')!;
    document.body.append(handle.elements[0]);
    select.click();
    const groups = Array.from(document.querySelectorAll<HTMLElement>('.theme-select-menu__group'));
    expect(groups.map((group) => group.querySelector('.theme-select-menu__group-label')?.textContent)).toEqual([
      '动态',
      '预设',
      '动态',
      undefined,
    ]);
    expect(
      Array.from(
        document.querySelectorAll<HTMLButtonElement>('.theme-select-menu [role="option"]'),
        (el) => el.dataset.value
      )
    ).toEqual(['a', 'a2', 'b', 'c', 'd']);
    expect(
      Array.from(groups[0]!.querySelectorAll<HTMLButtonElement>('[role="option"]'), (el) => el.dataset.value)
    ).toEqual(['a', 'a2']);
  });
});
