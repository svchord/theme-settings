import { describe, expect, it } from 'vitest';
import { allItems, parseThemeConfig } from '@/config/parse';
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
        { id: 'unknown', type: 'color', title: '未知类型', apply: { kind: 'attribute', name: 'data-x' } },
      ])
    );
    expect(config ? allItems(config).map((item) => item.id) : []).toEqual(['ok']);
    expect(warnings.length).toBe(2);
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

  it('解析 features 数组，拆出 place / when / options', () => {
    const { config } = parseThemeConfig({
      ...wrap([ITEMS[0]]),
      features: [
        {
          id: 'ripple',
          place: { tab: 'general', group: 'function' },
          when: { style: 'm3' },
          options: { selector: '.b3-button', duration: 225 },
        },
        { id: 'slider' },
      ],
    });
    expect(config?.features).toEqual([
      {
        id: 'ripple',
        place: { tab: 'general', group: 'function' },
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

  it('place 拼错键时警告，不静默当成没写', () => {
    const { config, warnings } = parseThemeConfig({
      ...wrap([ITEMS[0]]),
      features: [{ id: 'ripple', place: { tabn: 'general' } }],
    });
    expect(config?.features).toEqual([{ id: 'ripple' }]);
    expect(warnings.some((w) => w.includes('place.tab'))).toBe(true);
  });

  it('place 不是对象时警告', () => {
    const { warnings } = parseThemeConfig({ ...wrap([ITEMS[0]]), features: [{ id: 'ripple', place: 'x' }] });
    expect(warnings.some((w) => w.includes('place 不是对象'))).toBe(true);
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
      features: [{ id: 'ripple' }, { id: 'ripple' }],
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
    expect(config?.tabs.length).toBe(1);
    expect(warnings.some((w) => w.includes('重复'))).toBe(true);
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
