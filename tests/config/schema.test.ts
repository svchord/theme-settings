import { Ajv } from 'ajv';
import { ITEMS, wrap } from '../fixtures';
import { allItems, parseThemeConfig } from '@/config/parse';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { baseConfig, baseItemIds, mergeConfigs } from '@/config/merge';
import { effectiveValue, isDisabled, isVisible, matchesWhen } from '@/apply/values';
import { migrateColorScheme, themeValues, type Store } from '@/store';
import { createSettingRows } from '@/panel/rows';
import { ThemeApplier } from '@/apply/applier';
import { paletteExtensions, featureRegistry } from '@/features/registry';

const schemaPath = resolve(process.cwd(), 'public/schema/theme-setting.schema.json');

type Schema = {
  definitions: {
    feature: {
      properties: { id: { enum: string[] } };
    };
    item: {
      properties: { id: { not: { enum: string[] } } };
    };
  };
};

const schema = JSON.parse(readFileSync(schemaPath, 'utf8')) as Schema;

describe('theme-setting schema', () => {
  /**
   * schema 是插件对外公布的配置契约，feature 枚举必须和注册表一致。
   * 这条断言防的是「加了 feature 忘了改 schema」——主题作者会在编辑器里
   * 看到合法 id 被标红，而插件其实是支持的。
   */
  it('公开功能与注册表一致，保留内置 item id 与 baseConfig 一致', () => {
    const declared = schema.definitions.feature.properties.id.enum;
    expect([...declared].sort()).toEqual([...featureRegistry.keys()].sort());
    for (const feature of baseConfig.features ?? []) expect(declared).toContain(feature.id);
    expect([...schema.definitions.item.properties.id.not.enum].sort()).toEqual([...baseItemIds()].sort());
  });
});

const validate = new Ajv({ strict: false, allErrors: true }).compile(schema);
const remCraft = resolve(process.cwd(), '../rem-craft-dev');
const themeConfig = resolve(remCraft, 'public/theme-setting.json');

describe('公开 JSON 配置与运行时', () => {
  const color = {
    id: 'seed',
    title: 'Seed',
    type: 'color',
    default: '#123456',
    apply: { kind: 'palette', generator: 'm3' },
  };
  const select = {
    id: 'style',
    title: 'Style',
    type: 'select',
    default: 'm3',
    apply: { kind: 'attribute', name: 'data-style' },
  };
  const variable = { kind: 'variable', name: '--theme-motion' };

  it('公开配置与运行时接受有效的开关、下拉框和调色板设置', () => {
    const data = wrap([...ITEMS, color, { ...ITEMS[1], id: 'fade', apply: { ...variable, on: '1', off: '0' } }]);
    expect(validate(data), JSON.stringify(validate.errors)).toBe(true);
    expect(parseThemeConfig(data).warnings).toEqual([]);
  });

  it('纯条件开关和下拉可以省略 apply，但 color 必须带 palette 或 variable apply', () => {
    const switchOnly = { id: 'motionOnly', type: 'switch', title: 'Motion', default: true };
    const selectOnly = { id: 'selectOnly', type: 'select', title: 'Select', default: 'a', options: [{ value: 'a' }] };
    const data = wrap([switchOnly, selectOnly]);
    expect(validate(data), JSON.stringify(validate.errors)).toBe(true);
    const parsed = parseThemeConfig(data);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.config?.tabs[0].groups[0].items.every((item) => !item.apply)).toBe(true);

    const { apply: _apply, ...colorNoApply } = color;
    expect(validate(wrap([colorNoApply]))).toBe(false);
    const badColor = parseThemeConfig(wrap([colorNoApply]));
    expect(badColor.config).toBeNull();
    expect(badColor.warnings[0]).toContain('apply');
  });

  it('color 支持 variable apply 写单色变量，非 palette/variable 目标仍拒绝', () => {
    const lineColor = {
      id: 'lineColor',
      type: 'color',
      title: 'Line color',
      default: '#3575f0',
      apply: { kind: 'variable', name: '--ts-bullet-line-color' },
    };
    const data = wrap([lineColor]);
    expect(validate(data), JSON.stringify(validate.errors)).toBe(true);
    const parsed = parseThemeConfig(data);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.config?.tabs[0].groups[0].items[0]).toMatchObject({
      type: 'color',
      default: '#3575f0',
      apply: lineColor.apply,
    });

    const themeDefault = { ...lineColor, default: 'theme' };
    expect(validate(wrap([themeDefault])), JSON.stringify(validate.errors)).toBe(true);
    expect(parseThemeConfig(wrap([themeDefault])).warnings).toEqual([]);
    expect(parseThemeConfig(wrap([themeDefault])).config?.tabs[0].groups[0].items[0].default).toBe('theme');

    // palette 种子色不能用 'theme' 作为 default
    expect(parseThemeConfig(wrap([{ ...color, default: 'theme' }])).warnings.length).toBeGreaterThan(0);

    const badApply = { ...lineColor, apply: { kind: 'attribute', name: 'data-c' } };
    expect(validate(wrap([badApply]))).toBe(false);
    expect(parseThemeConfig(wrap([badApply])).warnings[0]).toContain('palette');
  });

  it.each([
    [{ ...color, apply: select.apply }, 'palette'],
    [{ ...color, default: 'blue' }, 'default'],
    [select, 'options'],
    [{ ...select, options: [] }, 'options'],
    [{ ...ITEMS[0], apply: { kind: 'class', name: 'compact' } }, 'class'],
    [{ ...ITEMS[1], apply: variable }, 'variable'],
    [{ ...ITEMS[1], apply: color.apply }, 'palette'],
  ] as const)('拒绝非法配置 %o 并给出对应原因', (item, reason) => {
    const data = wrap([item]);
    expect(validate(data)).toBe(false);
    const { config, warnings } = parseThemeConfig(data);
    expect(config).toBeNull();
    expect(warnings[0]).toContain(reason);
  });

  it('schema 与解析器在可选项与保留规则上保持一致', () => {
    const validSwitch = { id: 'motionOnly', type: 'switch', title: 'M', default: true };
    const validCases = [
      { ...wrap([validSwitch]), features: [{ id: 'ripple', when: null }] },
      wrap([{ id: 's', type: 'select', title: 'S', default: 'a', options: [{ value: 'a' }] }]),
      { tabs: [{ id: 't', title: 'T', icon: 'iconTheme', groups: [{ id: 'g', items: [validSwitch] }] }] },
    ];
    for (const data of validCases) {
      expect(validate(data), JSON.stringify(validate.errors)).toBe(true);
      expect(parseThemeConfig(data).warnings).toEqual([]);
    }

    const invalidCases = [
      wrap([{ ...validSwitch, id: 'menuAnim' }]),
      { tabs: [{ id: '__base__', title: 'T', groups: [{ items: [validSwitch] }] }] },
      { tabs: [{ id: 't', title: 'T', icon: '1bad', groups: [{ items: [validSwitch] }] }] },
      { tabs: [{ id: 't', title: 'T', groups: [{ id: 'bad id', items: [validSwitch] }] }] },
      wrap([{ id: 's', type: 'select', title: 'S', default: 'a', options: [{ value: '' }] }]),
      { ...wrap([validSwitch]), features: [{ id: 'ripple', when: {} }] },
    ];
    for (const data of invalidCases) {
      expect(validate(data)).toBe(false);
      expect(parseThemeConfig(data).warnings.length).toBeGreaterThan(0);
    }
  });

  it('滑块支持自定义 selector，旧的 place 不再写入新配置', () => {
    const entry = { id: 'slider', options: { selector: '.custom-range' } };
    const data = {
      ...wrap([ITEMS[0]]),
      features: [entry],
    };
    expect(validate(data)).toBe(true);
    expect(parseThemeConfig(data).config?.features).toEqual([entry]);
    const legacy = { ...data, features: [{ ...entry, place: { tab: 'test' } }] };
    expect(validate(legacy)).toBe(false);
    expect(parseThemeConfig(legacy).config?.features).toEqual([entry]);
  });

  it.each([{}, { style: 'm3', sideMerge: 1 }, { sideMerge: [] }])('拒绝无效条件，避免意外挂载 %o', (when) => {
    const data = {
      ...wrap([ITEMS[0]]),
      features: [{ id: 'layout-corners', when }],
    };
    expect(validate(data)).toBe(false);
    const parsed = parseThemeConfig(data);
    expect(parsed.config).not.toBeNull();
    expect(parsed.config?.features).toBeUndefined();
    expect(parsed.warnings.join('')).toContain('when');
  });

  it.skipIf(!existsSync(themeConfig))('侧窗合并独立于顶栏融合，只有页签几何跟随顶栏', () => {
    const { config } = parseThemeConfig(JSON.parse(readFileSync(themeConfig, 'utf8')));
    const merged = mergeConfigs(config);
    for (const toolbar of [true, false]) {
      const active = (id: string, values = {}) =>
        matchesWhen(merged.features!.find((f) => f.id === id)!.when!, merged, values, { 'env.toolbarMerge': toolbar });
      expect(active('layout-corners')).toBe(true);
      expect(active('layout-corners', { sideMerge: false })).toBe(false);
      expect(active('layout-corners', { style: 'fluent' })).toBe(false);
      expect(active('tab-bar')).toBe(toolbar);
    }
  });

  it.skipIf(!existsSync(themeConfig))('顶栏思源图标暂仅 Windows 可见和挂载', () => {
    const { config } = parseThemeConfig(JSON.parse(readFileSync(themeConfig, 'utf8')));
    const merged = mergeConfigs(config);
    const item = allItems(merged).find((entry) => entry.id === 'topbarLogo')!;
    const feature = merged.features!.find((entry) => entry.id === 'topbar-logo')!;
    for (const platform of ['windows', 'mac', 'linux', 'harmony']) {
      const env = { 'env.platform': platform };
      expect(isVisible(item, merged, {}, env)).toBe(platform === 'windows');
      expect(matchesWhen(feature.when!, merged, { topbarLogo: true }, env)).toBe(platform === 'windows');
    }
  });

  it.skipIf(!existsSync(themeConfig))('独立 GM3 兼容旧版自动风格，保留手动风格和种子色', () => {
    const { config } = parseThemeConfig(JSON.parse(readFileSync(themeConfig, 'utf8')));
    const seed = allItems(config!).find((item) => item.id === 'seed')!;
    const variants = allItems(config!).find((item) => item.id === 'colorScheme')!;
    expect(variants.default).toBe('gm3');
    expect(variants.options?.map((option) => option.value)).toEqual([
      'gm3',
      'tonal-spot',
      'expressive',
      'vibrant',
      'neutral',
      'fidelity',
      'monochrome',
    ]);
    const cases: [Store[string], string][] = [
      [{}, 'gm3'],
      [{ seed: '#0B57D0', colorScheme: 'auto' }, 'gm3'],
      [{ seed: '#410606' }, 'tonal-spot'],
      [{ seed: '#410606', colorScheme: 'auto' }, 'tonal-spot'],
      [{ seed: '#410606', colorScheme: 'gm3' }, 'gm3'],
      [{ seed: '#410606', colorScheme: 'expressive' }, 'expressive'],
    ];
    for (const [saved, expected] of cases) {
      const store = { A: saved, B: { seed: '#badbad' } };
      const migrated = migrateColorScheme(store, 'A', config);
      expect(migrated.B).toBe(store.B);
      expect(migrateColorScheme(migrated, 'A', config)).toBe(migrated);
      const values = themeValues(migrated, 'A', config);
      expect(values.colorScheme).toBe(expected);
      expect(values.seed).toBe(saved.seed ?? seed.default);
    }
    const values = { seed: '#410606', colorScheme: 'gm3' };
    expect(isDisabled(seed, config!, values)).toBe(true);
    expect(effectiveValue(seed, config!, values)).toBe('#0b57d0');
    values.colorScheme = 'monochrome';
    expect(isDisabled(seed, config!, values)).toBe(true);
    values.colorScheme = 'tonal-spot';
    expect(isDisabled(seed, config!, values)).toBe(false);
    expect(effectiveValue(seed, config!, values)).toBe('#410606');
  });

  it.skipIf(!existsSync(themeConfig))('切换风格时更新种子色提示，恢复编辑时清除提示', () => {
    const texts = JSON.parse(readFileSync(resolve(remCraft, 'public/theme-setting.i18n.json'), 'utf8'));
    const { config } = parseThemeConfig(JSON.parse(readFileSync(themeConfig, 'utf8')), texts);
    const seed = allItems(config!).find((item) => item.id === 'seed')!;
    const rows = createSettingRows({
      config: config!,
      items: [seed],
      values: {},
      env: {},
      lang: 'zh-CN',
      t: (key) => key,
      onChange: () => undefined,
    });
    const hint = rows.elements[0].querySelector('.config-item__hint')!;
    expect(hint.textContent).toBe(texts['seed.gm3Reason']['zh-CN']);
    rows.update({ colorScheme: 'monochrome' });
    expect(hint.textContent).toBe(texts['seed.monochromeReason']['zh-CN']);
    rows.update({ colorScheme: 'neutral' });
    expect(hint.textContent).toBe('');
    expect(hint.classList.contains('fn__none')).toBe(true);
  });

  it.skipIf(!existsSync(themeConfig))('配套主题的配置、功能、色阶和选项能被插件识别', () => {
    const raw = JSON.parse(readFileSync(themeConfig, 'utf8'));
    expect(validate(raw), JSON.stringify(validate.errors)).toBe(true);
    const { config, warnings } = parseThemeConfig(raw);
    expect(warnings).toEqual([]);
    expect(config).not.toBeNull();
    for (const feature of config!.features ?? []) expect(featureRegistry.has(feature.id), feature.id).toBe(true);
    const seed = allItems(config!).find((item) => item.apply?.kind === 'palette')!;
    if (seed.apply?.kind !== 'palette') throw new Error('seed 必须是 palette apply');
    const generator = paletteExtensions.get(seed.apply.generator)!;
    expect(seed.apply.schemeFrom).toBe('colorScheme');
    const css = generator.generate(String(seed.default), seed.apply, 'neutral');
    const roles = readFileSync(resolve(remCraft, 'src/tokens/m3/_sys-color.scss'), 'utf8');
    const refs = new Set([...roles.matchAll(/'([a-z-]+)':/g)].map((m) => m[1]));
    expect(refs.size).toBe(48);
    for (const ref of refs) expect(css).toContain('--md-sys-color-' + ref + ':');
    const applier = new ThemeApplier(document.createElement('div'), paletteExtensions);
    const style = () => document.getElementById('theme-settings-vars')?.textContent ?? '';
    expect(applier.apply(config, {})).toEqual([]);
    expect(style()).not.toContain('--md-sys-color');
    const values = { colorScheme: 'neutral' };
    applier.apply(config, values);
    expect(style()).toContain('--md-sys-color-primary: #5c5e67;');
    applier.apply(config, values, { 'env.themeMode': 'dark' });
    expect(style()).toContain('--md-sys-color-surface-container-low: #131314;');
    applier.apply(config, { seed: '#410606', colorScheme: 'gm3' });
    expect(style()).not.toContain('--md-sys-color');
    applier.apply(config, { seed: '#0b57d0', colorScheme: 'tonal-spot' });
    expect(style()).toContain('--md-sys-color-primary: #4d5e8b;');
    applier.apply(config, { ...values, style: 'fluent' });
    expect(style()).not.toContain('--md-sys-color');
    applier.apply(config, {});
    expect(style()).not.toContain('--md-sys-color');
    applier.reset();
    const scroll = config!.features!.find((feature) => feature.id === 'scroll-capsule')!;
    const scrollApply = allItems(config!).find((item) => item.id === 'scrollHide')!.apply;
    expect(scrollApply?.kind).toBe('attribute');
    expect(scroll.options?.hoverAttribute).toBe(scrollApply?.kind === 'attribute' ? scrollApply.name : undefined);
  });
});
