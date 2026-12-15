import { Ajv } from 'ajv';
import { ITEMS, wrap } from '../fixtures';
import { allItems, parseThemeConfig } from '@/config/parse';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { baseConfig, mergeConfigs } from '@/config/merge';
import { matchesWhen } from '@/apply/values';
import { paletteExtensions, themeFeatures } from '@/features/registry';

const schemaPath = resolve(process.cwd(), 'public/schema/theme-setting.schema.json');

type Schema = {
  definitions: {
    feature: {
      properties: { id: { enum: string[] } };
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
  it('公开功能与注册表一致，包含全部内置功能', () => {
    const declared = schema.definitions.feature.properties.id.enum;
    expect([...declared].sort()).toEqual([...themeFeatures.keys()].sort());
    for (const feature of baseConfig.features ?? []) expect(declared).toContain(feature.id);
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

  it.each([
    [{ id: 'motion', type: 'switch', title: 'Motion', default: true }, 'apply'],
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

  it.skipIf(!existsSync(themeConfig))('配套主题的配置、功能、色阶和选项能被插件识别', () => {
    const raw = JSON.parse(readFileSync(themeConfig, 'utf8'));
    expect(validate(raw), JSON.stringify(validate.errors)).toBe(true);
    const { config, warnings } = parseThemeConfig(raw);
    expect(warnings).toEqual([]);
    expect(config).not.toBeNull();
    for (const feature of config!.features ?? []) expect(themeFeatures.has(feature.id), feature.id).toBe(true);
    const seed = allItems(config!).find((item) => item.apply?.kind === 'palette')!;
    const generator = paletteExtensions.get(seed.apply!.generator!)!;
    const css = generator.generate(String(seed.default), seed.apply!);
    const roles = readFileSync(resolve(remCraft, 'src/tokens/material/_sys-color.scss'), 'utf8');
    const refs = new Set([...roles.matchAll(/:\s*'([a-z-]+\d+)'/g)].map((m) => m[1]));
    expect(refs.size).toBeGreaterThan(0);
    for (const ref of refs) expect(css).toContain('--md-ref-palette-' + ref + ':');
    const scroll = config!.features!.find((feature) => feature.id === 'scroll-capsule')!;
    expect(scroll.options?.hoverAttribute).toBe(
      allItems(config!).find((item) => item.id === 'scrollHide')!.apply?.name
    );
  });
});
