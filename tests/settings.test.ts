import { describe, expect, it } from 'vitest';
import { isVisible, resolveValue, ThemeApplier } from '@/apply';
import { m3PaletteCss } from '@/palette';
import { createSettingItems } from '@/setting-items';
import { defaultValues, normalizeValues, normalizeStore, themeValues } from '@/settings';
import { allItems, parseThemeConfig, resolveText, themeNameFromHref } from '@/theme-config';
import type { ThemeConfig } from '@/theme-config';

const ITEMS = [
  {
    id: 'density',
    type: 'select',
    title: 'Density',
    default: 'comfortable',
    options: [
      { value: 'comfortable', label: 'Comfortable' },
      { value: 'compact', label: 'Compact' },
      { value: 'spacious', label: 'Spacious' },
    ],
    apply: { kind: 'attribute', name: 'data-theme-density' },
  },
  {
    id: 'motion',
    type: 'switch',
    title: 'Motion',
    default: true,
    apply: { kind: 'attribute', name: 'data-theme-motion', on: 'on', off: 'off' },
  },
  {
    id: 'compact-radius',
    type: 'select',
    title: 'Radius',
    default: 'medium',
    showWhen: { density: 'compact' },
    options: [
      { value: 'medium', label: 'Medium' },
      { value: 'large', label: 'Large' },
    ],
    apply: { kind: 'variable', name: '--theme-radius' },
  },
  {
    id: 'accent',
    type: 'switch',
    title: 'Accent',
    default: false,
    showWhen: { density: ['compact', 'comfortable'] },
    apply: { kind: 'class', name: 'theme-accent' },
  },
];

/** 把一组配置项包成合法的 tabs → groups 结构，测试里不用重复写壳。 */
const wrap = (items: unknown[], groups?: unknown[]) => ({
  tabs: [{ id: 'main', title: 'Main', groups: groups ?? [{ items }] }],
});

function loadConfig(): ThemeConfig {
  const { config } = parseThemeConfig(wrap(ITEMS));
  if (!config) throw new Error('fixture 解析失败');
  return config;
}

describe('parseThemeConfig', () => {
  it('解析配置项与默认值', () => {
    const config = loadConfig();
    expect(allItems(config).length).toBe(4);
    expect(defaultValues(config)).toEqual({
      density: 'comfortable',
      motion: true,
      'compact-radius': 'medium',
      accent: false,
    });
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
    expect(defaultValues(config)).toEqual({ s: 'a' });
    expect(warnings.some((w) => w.includes('不在 options'))).toBe(true);
  });
});

describe('normalizeValues', () => {
  const config = loadConfig();

  it('丢弃未知 id 与非法取值', () => {
    const values = normalizeValues(config, { density: 'compact', ghost: 'x', motion: 'nope', accent: true });
    expect(values.density).toBe('compact');
    expect(values.motion).toBe(true);
    expect(values.accent).toBe(true);
    expect('ghost' in values).toBe(false);
  });

  it('null 输入回退默认', () => {
    expect(normalizeValues(config, null)).toEqual(defaultValues(config));
  });
});

describe('isVisible', () => {
  const config = loadConfig();

  it('依赖项命中才可见', () => {
    const item = allItems(config)[2];
    expect(isVisible(item, config, { density: 'comfortable' })).toBe(false);
    expect(isVisible(item, config, { density: 'compact' })).toBe(true);
  });

  it('数组表示命中其一', () => {
    const item = allItems(config)[3];
    expect(isVisible(item, config, { density: 'comfortable' })).toBe(true);
    expect(isVisible(item, config, { density: 'spacious' })).toBe(false);
  });

  it('依赖的 id 不存在时视为不可见', () => {
    const { config: broken } = parseThemeConfig(
      wrap([
        {
          id: 'a',
          type: 'switch',
          title: 'a',
          default: false,
          showWhen: { missing: true },
          apply: { kind: 'attribute', name: 'data-a' },
        },
      ])
    );
    expect(isVisible(allItems(broken!)[0], broken!, {})).toBe(false);
  });
});

describe('resolveValue', () => {
  const config = loadConfig();

  it('非法取值回退默认值', () => {
    const density = allItems(config)[0];
    expect(resolveValue(density, { density: 'nope' })).toBe('comfortable');
    expect(resolveValue(density, { density: 'compact' })).toBe('compact');
  });
});

describe('ThemeApplier', () => {
  const config = loadConfig();

  it('默认值不写属性，非默认值写属性', () => {
    const root = document.createElement('div');
    const applier = new ThemeApplier(root);
    applier.apply(config, { density: 'comfortable', motion: true, 'compact-radius': 'medium', accent: false });
    expect(root.hasAttribute('data-theme-density')).toBe(false);
    expect(root.hasAttribute('data-theme-motion')).toBe(false);

    applier.apply(config, { density: 'compact', motion: false, 'compact-radius': 'large', accent: true });
    expect(root.getAttribute('data-theme-density')).toBe('compact');
    expect(root.getAttribute('data-theme-motion')).toBe('off');
    expect(root.classList.contains('theme-accent')).toBe(true);
    expect(document.getElementById('theme-settings-vars')?.textContent).toContain('--theme-radius: large');
  });

  it('隐藏的依赖项不写入', () => {
    const root = document.createElement('div');
    const applier = new ThemeApplier(root);
    applier.apply(config, { density: 'comfortable', motion: true, 'compact-radius': 'large', accent: false });
    expect(document.getElementById('theme-settings-vars')).toBeNull();
  });

  it('reset 清掉自己写过的一切', () => {
    const root = document.createElement('div');
    const applier = new ThemeApplier(root);
    applier.apply(config, { density: 'compact', motion: false, 'compact-radius': 'large', accent: true });
    applier.reset();
    expect(root.hasAttribute('data-theme-density')).toBe(false);
    expect(root.hasAttribute('data-theme-motion')).toBe(false);
    expect(root.classList.contains('theme-accent')).toBe(false);
    expect(document.getElementById('theme-settings-vars')).toBeNull();
  });
});

describe('createSettingItems', () => {
  const config = loadConfig();
  const lang = 'zh-CN';

  it('每条配置项生成一条 item', () => {
    const handle = createSettingItems({
      config,
      items: allItems(config),
      values: defaultValues(config),
      lang,
      t: (key) => key,
      onChange: () => undefined,
    });
    expect(handle.items.length).toBe(allItems(config).length);
    expect(handle.items.every((item) => typeof item.createActionElement === 'function')).toBe(true);
  });

  it('控件初值与变更回调正确', () => {
    const changes: Array<[string, unknown]> = [];
    const handle = createSettingItems({
      config,
      items: allItems(config),
      values: { ...defaultValues(config), density: 'compact', motion: false },
      lang,
      t: (key) => key,
      onChange: (id, value) => changes.push([id, value]),
    });

    const select = handle.items[0].createActionElement!() as HTMLSelectElement;
    expect(select.value).toBe('compact');
    select.value = 'comfortable';
    select.dispatchEvent(new Event('change'));
    expect(changes).toContainEqual(['density', 'comfortable']);

    const toggle = handle.items[1].createActionElement!() as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));
    expect(changes).toContainEqual(['motion', true]);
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

describe('themeNameFromHref', () => {
  it('从主题样式表地址解析主题名', () => {
    expect(themeNameFromHref('/appearance/themes/My Theme/theme.css?v=3.1.0')).toBe('My Theme');
    expect(themeNameFromHref('/appearance/themes/My%20Theme/theme.css')).toBe('My Theme');
    expect(themeNameFromHref(null)).toBeNull();
  });
});

describe('normalizeStore', () => {
  it('按主题保留值并丢弃非法结构', () => {
    const store = normalizeStore({ A: { density: 'compact' }, B: 'nope' });
    expect(store.A).toEqual({ density: 'compact' });
    expect('B' in store).toBe(false);
    expect(normalizeStore(null)).toEqual({});
  });

  it('themeValues 无该主题记录时回退默认', () => {
    const config = loadConfig();
    expect(themeValues({}, 'X', config)).toEqual(defaultValues(config));
  });
});

describe('m3PaletteCss', () => {
  it('默认种子与主题内置色板一致', () => {
    const css = m3PaletteCss('#1a73e8');
    expect(css).toContain('--md-ref-palette-primary40: #005bc0;');
    expect(css).toContain('--md-ref-palette-primary50: #1b73e8;');
    expect(css).toContain('--md-ref-palette-neutral98: #f9f9ff;');
  });

  it('换种子会改变主色，且 error 色族不随种子变化', () => {
    const a = m3PaletteCss('#1a73e8');
    const b = m3PaletteCss('#6750a4');
    expect(a).not.toBe(b);
    // SchemeContent 保留种子色自身 chroma，tone40 恰好等于种子本身。
    expect(b).toContain('--md-ref-palette-primary40: #6750a4;');
    expect(a).toContain('--md-ref-palette-error40: #ba1a1a;');
    expect(b).toContain('--md-ref-palette-error40: #ba1a1a;');
  });

  it('6 个色族 × 24 档 = 144 条声明', () => {
    expect((m3PaletteCss('#6750a4').match(/--md-ref-palette-/g) || []).length).toBe(144);
  });

  it('相同种子命中缓存，输出字符串相同', () => {
    expect(m3PaletteCss('#6750a4')).toBe(m3PaletteCss('#6750a4'));
    expect(m3PaletteCss('#6750A4')).toBe(m3PaletteCss('#6750a4'));
  });
});
