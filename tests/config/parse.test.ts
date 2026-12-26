import { allItems } from '@/config/items';
import { describe, expect, it } from 'vitest';
import { parseThemeConfig } from '@/config/parse';
import { resolveText } from '@/config/text';
import { ITEMS, loadConfig, wrap } from '../fixtures';

describe('parseThemeConfig', () => {
  it('解析配置项与默认值', () => {
    const config = loadConfig();
    expect(allItems(config).length).toBe(4);
    expect(allItems(config).map((item) => item.default)).toEqual(['comfortable', true, 'medium', false]);
  });

  it('按分组解析并保留组 id 与标题', () => {
    const { config } = parseThemeConfig({
      tabs: [
        {
          id: 'style',
          title: 'Style',
          groups: [{ id: 'appearance', title: 'Appearance', items: [ITEMS[0]] }, { items: [ITEMS[1]] }],
        },
      ],
    });
    expect(config?.tabs[0].groups.map((group) => group.id ?? null)).toEqual(['appearance', null]);
    expect(config?.tabs[0].groups[1].title).toBeUndefined();
    expect(allItems(config!).length).toBe(2);
  });

  it('缺少 groups 时告警', () => {
    const { config, warnings } = parseThemeConfig({
      tabs: [{ id: 'a', title: 'A', items: [ITEMS[0]] }],
    });
    expect(config).toBeNull();
    expect(warnings.some((w) => w.includes('缺少 groups'))).toBe(true);
  });

  it('坏项跳过并给出 warning，好项保留', () => {
    const { config, warnings } = parseThemeConfig(
      wrap([
        { id: 'ok', type: 'switch', title: '好', default: false, apply: { kind: 'attribute', name: 'data-ok' } },
        { id: 'bad id', type: 'switch', title: '坏', default: false, apply: { kind: 'attribute', name: 'data-bad' } },
        {
          id: 'unknown',
          type: 'range',
          title: '未知类型',
          default: 'small',
          apply: { kind: 'attribute', name: 'data-x' },
        },
      ])
    );
    expect(config ? allItems(config).map((item) => item.id) : []).toEqual(['ok']);
    expect(warnings).toEqual([expect.stringContaining('id 非法'), expect.stringMatching(/"unknown".*type/)]);
  });

  it('没有可用项时返回 null', () => {
    expect(parseThemeConfig({ tabs: [] }).config).toBeNull();
    expect(parseThemeConfig('nope').config).toBeNull();
  });

  it('select 的 default 不在 options 里时回退到第一个', () => {
    const { config, warnings } = parseThemeConfig(
      wrap([
        {
          id: 's',
          type: 'select',
          title: 's',
          default: 'missing',
          options: [{ value: 'a', label: 'A' }],
          apply: { kind: 'attribute', name: 'data-s' },
        },
      ])
    );
    expect(allItems(config!)[0].default).toBe('a');
    expect(warnings.some((w) => w.includes('不在 options'))).toBe(true);
  });

  it('解析 features 数组，拆出 when / options', () => {
    const { config } = parseThemeConfig({
      ...wrap([ITEMS[0]]),
      features: [
        {
          id: 'ripple',
          when: { style: 'm3' },
          options: { selector: '.b3-button', duration: 225 },
        },
        { id: 'slider' },
      ],
    });
    expect(config?.features).toEqual([
      {
        id: 'ripple',
        when: { style: 'm3' },
        options: { selector: '.b3-button', duration: 225 },
      },
      { id: 'slider' },
    ]);
  });

  it('features 不是数组时报错并忽略', () => {
    const { config, warnings } = parseThemeConfig({ ...wrap([ITEMS[0]]), features: { ripple: {} } });
    expect(config?.features).toBeUndefined();
    expect(warnings.some((w) => w.includes('必须是数组'))).toBe(true);
  });

  it('options 不是对象时警告', () => {
    const { config, warnings } = parseThemeConfig({
      ...wrap([ITEMS[0]]),
      features: [{ id: 'ripple', options: 'bad' }],
    });
    expect(config?.features).toEqual([{ id: 'ripple' }]);
    expect(warnings.some((w) => w.includes('options 不是对象'))).toBe(true);
  });

  it('when 不是对象时警告', () => {
    const { warnings } = parseThemeConfig({ ...wrap([ITEMS[0]]), features: [{ id: 'ripple', when: 1 }] });
    expect(warnings.some((w) => w.includes('when 不是对象'))).toBe(true);
  });

  it('重复 feature id 只保留第一个', () => {
    const { config, warnings } = parseThemeConfig({
      ...wrap([ITEMS[0]]),
      features: [{ id: 'ripple' }, { id: 'ripple', options: { selector: '.other' } }],
    });
    expect(config?.features).toEqual([{ id: 'ripple' }]);
    expect(warnings.some((w) => w.includes('重复'))).toBe(true);
  });

  it('重复页签 id 只保留第一个', () => {
    const { config, warnings } = parseThemeConfig({
      tabs: [
        { id: 'a', title: 'A', groups: [{ items: [ITEMS[0]] }] },
        { id: 'a', title: 'A2', groups: [{ items: [ITEMS[1]] }] },
      ],
    });
    expect(config?.tabs.map((tab) => tab.title)).toEqual(['A']);
    expect(warnings.some((w) => w.includes('重复'))).toBe(true);
  });

  it('非法 showWhen、拼错环境值与未知依赖都给出告警，非法 force.value 被忽略', () => {
    const { config, warnings } = parseThemeConfig({
      ...wrap([
        {
          id: 'a',
          type: 'switch',
          title: 'A',
          default: true,
          apply: { kind: 'attribute', name: 'data-a' },
          showWhen: { a: 123 },
        },
        {
          id: 'b',
          type: 'select',
          title: 'B',
          default: 'x',
          options: [{ value: 'x' }],
          apply: { kind: 'attribute', name: 'data-b' },
          force: { value: 'not-option', when: { 'env.platfrom': 'windows' } },
          disabledWhen: { when: { missingDep: true }, reason: 'r' },
          showWhen: { 'env.toolbarMerge': 'yes' },
        },
      ]),
      features: [{ id: 'ripple', when: { alsoMissing: true } }],
    });
    expect(config).not.toBeNull();
    const joined = warnings.join('\n');
    expect(joined).toContain('showWhen 条件无效');
    expect(joined).toContain('引用了未知环境值 "env.platfrom"');
    expect(joined).toContain('条件值无效');
    expect(joined).toContain('force.value 不在 options');
    expect(joined).toContain('"missingDep"');
    expect(joined).toContain('"alsoMissing"');
    expect(allItems(config!)[0].showWhen).toBeUndefined();
    expect(allItems(config!)[1].force).toBeUndefined();
  });

  it('合法的 env 条件不产生告警；feature when 支持 null 显式清空', () => {
    const { config, warnings } = parseThemeConfig({
      ...wrap([ITEMS[0]]),
      features: [
        {
          id: 'ripple',
          when: { 'env.platform': 'windows', 'env.themeMode': ['light', 'dark'], 'env.toolbarMerge': false },
        },
      ],
    });
    expect(warnings).toEqual([]);
    expect(config?.features).toHaveLength(1);

    const cleared = parseThemeConfig({ ...wrap([ITEMS[0]]), features: [{ id: 'ripple', when: null }] });
    expect(cleared.config?.features).toEqual([{ id: 'ripple', when: null }]);
  });

  it('拒绝占用 __base__ 与内置 item id，非法分组 id 和 icon 给出告警', () => {
    const { config, warnings } = parseThemeConfig({
      tabs: [
        { id: '__base__', title: 'Fake', groups: [{ items: [ITEMS[0]] }] },
        {
          id: 'mine',
          title: 'Mine',
          icon: 'bad icon',
          groups: [
            {
              id: 'bad id',
              items: [{ id: 'menuAnim', type: 'switch', title: 'Fake', default: false }, ITEMS[0]],
            },
          ],
        },
      ],
    });
    expect(config?.tabs.map((tab) => tab.id)).toEqual(['mine']);
    expect(config?.tabs[0].icon).toBeUndefined();
    expect(config?.tabs[0].groups[0].id).toBeUndefined();
    expect(allItems(config!).map((item) => item.id)).toEqual(['density']);
    expect(warnings.join('\n')).toContain('内置保留页签');
    expect(warnings.join('\n')).toContain('内置保留配置项');
    expect(warnings.some((w) => w.includes('分组 id 非法'))).toBe(true);
    expect(warnings.some((w) => w.includes('icon 非法'))).toBe(true);
  });

  it('option 省略 label 时回退到 value', () => {
    const { config, warnings } = parseThemeConfig(
      wrap([{ id: 's', type: 'select', title: 'S', default: 'a', options: [{ value: 'a' }] }])
    );
    expect(warnings).toEqual([]);
    expect(allItems(config!)[0].options?.[0]).toEqual({ value: 'a', label: 'a' });
  });

  it('互相矛盾的循环 force 必须一起忽略，保留原值', () => {
    const { config, warnings } = parseThemeConfig(
      wrap([
        { id: 'a', type: 'switch', title: 'A', default: false, force: { value: true, when: { b: false } } },
        { id: 'b', type: 'switch', title: 'B', default: false, force: { value: true, when: { a: true } } },
      ])
    );
    expect(warnings.filter((w) => w.includes('循环依赖'))).toHaveLength(2);
    expect(allItems(config!).every((item) => !item.force)).toBe(true);
  });

  it.each(['menuAnim', 'tabStyle', 'seed', 'missing'])(
    '错误的 schemeFrom %s 不能接管其他设置或隐藏自己',
    (schemeFrom) => {
      const { config, warnings } = parseThemeConfig(
        wrap([
          {
            id: 'seed',
            title: 'Seed',
            type: 'color',
            default: '#112233',
            apply: { kind: 'palette', generator: 'm3', schemeFrom, schemePlacement: 'picker' },
          },
        ])
      );
      expect(warnings.join('')).toContain(schemeFrom);
      expect(allItems(config!)[0].apply).not.toHaveProperty('schemePlacement');
    }
  );

  it('解析 palette 的 schemePlacement 与 option group；picker 必须带 schemeFrom', () => {
    const parsed = parseThemeConfig(
      wrap([
        {
          id: 'scheme',
          type: 'select',
          title: 'Scheme',
          default: 'a',
          options: [
            { value: 'a', label: 'A', group: '跟随色相' },
            { value: 'b', label: 'B', group: '预设' },
          ],
        },
        {
          id: 'seed',
          type: 'color',
          title: 'Seed',
          default: '#123456',
          apply: { kind: 'palette', generator: 'm3', schemeFrom: 'scheme', schemePlacement: 'picker' },
        },
      ])
    );
    expect(parsed.warnings).toEqual([]);
    const items = allItems(parsed.config!);
    expect(items[0]!.options?.[0]?.group).toBe('跟随色相');
    expect(items[1]!.apply).toEqual({
      kind: 'palette',
      generator: 'm3',
      schemeFrom: 'scheme',
      schemePlacement: 'picker',
    });

    const bad = parseThemeConfig(
      wrap([
        {
          id: 'seed',
          type: 'color',
          title: 'Seed',
          default: '#123456',
          apply: { kind: 'palette', generator: 'm3', schemePlacement: 'picker' },
        },
      ])
    );
    expect(bad.config).toBeNull();
    expect(bad.warnings[0]).toContain('apply');
  });

  it('解析 palette 的 schemeFrom / schemePlacement，并校验引用目标', () => {
    const parsed = parseThemeConfig(
      wrap([
        {
          id: 'scheme',
          type: 'select',
          title: 'Scheme',
          default: 'a',
          options: [{ value: 'a', label: 'A' }],
        },
        {
          id: 'seed',
          type: 'color',
          title: 'Seed',
          default: '#123456',
          apply: {
            kind: 'palette',
            generator: 'm3',
            schemeFrom: 'scheme',
            schemePlacement: 'picker',
          },
        },
      ])
    );
    expect(parsed.warnings).toEqual([]);
    const seed = allItems(parsed.config!).find((item) => item.id === 'seed')!;
    expect(seed.apply).toEqual({
      kind: 'palette',
      generator: 'm3',
      schemeFrom: 'scheme',
      schemePlacement: 'picker',
    });

    const bad = parseThemeConfig(
      wrap([
        {
          id: 'seed',
          type: 'color',
          title: 'Seed',
          default: '#123456',
          apply: {
            kind: 'palette',
            generator: 'm3',
            schemePlacement: 'picker',
            schemeFrom: 'missing-scheme',
          },
        },
      ])
    );
    expect(bad.warnings).toEqual(expect.arrayContaining([expect.stringContaining('missing-scheme')]));
    const invalid = parseThemeConfig(
      wrap([
        {
          id: 'seed',
          type: 'color',
          title: 'Seed',
          default: '#123456',
          apply: {
            kind: 'palette',
            generator: 'm3',
            schemeFrom: 'bad id',
            schemePlacement: 'picker',
          },
        },
      ])
    );
    expect(invalid.config).toBeNull();
  });
});

describe('resolveText', () => {
  it('字符串原样返回', () => {
    expect(resolveText('风格', 'zh-CN')).toBe('风格');
  });

  it('精确语言优先，其次主语言，再回退 default', () => {
    const value = { default: 'Style', 'zh-CN': '风格', zh: '风格(zh)' };
    expect(resolveText(value, 'zh-CN')).toBe('风格');
    expect(resolveText(value, 'zh-TW')).toBe('风格(zh)');
    expect(resolveText(value, 'en')).toBe('Style');
  });

  it('$key 从文案表取，缺失时回退为 key', () => {
    const table = {
      'style.title': { default: 'Style', 'zh-CN': '风格' },
    };
    expect(resolveText('$style.title', 'zh-CN', table)).toBe('风格');
    expect(resolveText('$style.title', 'en', table)).toBe('Style');
    expect(resolveText('$missing.key', 'zh-CN', table)).toBe('missing.key');
    expect(resolveText('字面量', 'zh-CN', table)).toBe('字面量');
  });

  it('undefined 与空对象返回空串', () => {
    expect(resolveText(undefined, 'zh-CN')).toBe('');
    expect(resolveText({}, 'zh-CN')).toBe('');
  });
});
