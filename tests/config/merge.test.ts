import { findItem } from '@/config/items';
import { describe, expect, it } from 'vitest';
import {
  baseConfig,
  baseItemIds,
  mergeConfigs,
  MENU_ANIM_ITEM_ID,
  POPUP_ANIM_ITEM_ID,
  SUBMENU_ANIM_ITEM_ID,
  TAB_ANIM_ITEM_ID,
  TAB_STYLE_CHROME,
  TAB_STYLE_ITEM_ID,
} from '@/config/merge';
import { effectiveValue, disabledReason, isVisible, matchesWhen } from '@/apply/values';
import { ENV_TOOLBAR_MERGE } from '@/env';
import type { ThemeConfig } from '@/config/types';

const theme: ThemeConfig = {
  tabs: [{ id: 'general', title: 'General', groups: [{ id: 'g', items: [] }] }],
  features: [{ id: 'ripple' }],
  texts: { a: 'A' },
};

const base: ThemeConfig = {
  tabs: [
    {
      id: '__base__',
      title: 'Built-in',
      groups: [{ id: 'b', items: [{ id: 'bullet-thread', type: 'switch', title: 'T', default: true }] }],
    },
  ],
  features: [{ id: 'vertical-tabs' }],
  texts: { b: 'B' },
};

describe('mergeConfigs', () => {
  it('主题没有配置时仍返回内置部分', () => {
    const merged = mergeConfigs(null, base);
    expect(merged.tabs).toHaveLength(1);
    expect(merged.features).toEqual([{ id: 'vertical-tabs' }]);
    expect(merged.texts).toEqual({ b: 'B' });
  });

  it('内置 tab 固定在最前，主题 tab 跟在后面', () => {
    const merged = mergeConfigs(theme, base);
    expect(merged.tabs.map((tab) => tab.id)).toEqual(['__base__', 'general']);
  });

  it('非保留的同 id 普通 tab 用主题的；__base__ 保留页签不能被主题替换', () => {
    const customBase: ThemeConfig = { ...base, tabs: [{ id: 'shared', title: 'Base', groups: [] }] };
    const replaced = mergeConfigs({ ...theme, tabs: [{ id: 'shared', title: 'Mine', groups: [] }] }, customBase);
    expect(replaced.tabs).toEqual([{ id: 'shared', title: 'Mine', groups: [] }]);

    const same: ThemeConfig = { ...theme, tabs: [{ id: '__base__', title: 'Mine', groups: [] }] };
    const merged = mergeConfigs(same, base);
    expect(merged.tabs).toHaveLength(1);
    expect(merged.tabs[0]?.title).toBe('Built-in');
  });

  it('features 与 texts 取并集，同 id 主题覆盖内置', () => {
    const overlap: ThemeConfig = {
      ...theme,
      features: [...(theme.features ?? []), { id: 'vertical-tabs', options: { x: 1 } }],
      texts: { ...theme.texts, b: 'Theme B' },
    };
    const merged = mergeConfigs(overlap, base);
    expect(merged.features).toEqual([{ id: 'ripple' }, { id: 'vertical-tabs', options: { x: 1 } }]);
    expect(merged.texts).toEqual({ a: 'A', b: 'Theme B' });
  });

  it('关闭顶栏融合时页签样式可见但禁用，恢复融合后按样式和动效开关挂载', () => {
    const style = findItem(baseConfig, TAB_STYLE_ITEM_ID)!;
    const animation = findItem(baseConfig, TAB_ANIM_ITEM_ID)!;
    const chrome = { [TAB_STYLE_ITEM_ID]: TAB_STYLE_CHROME };
    const separate = { [ENV_TOOLBAR_MERGE]: false };
    const merged = { [ENV_TOOLBAR_MERGE]: true };
    expect(isVisible(style, baseConfig, chrome, separate)).toBe(true);
    expect(disabledReason(style, baseConfig, chrome, separate)).not.toBeUndefined();
    expect(style.disabledWhen?.[0].reason).toBeTruthy();
    expect(effectiveValue(style, baseConfig, chrome, separate)).toBe('classic');
    expect(isVisible(animation, baseConfig, chrome, separate)).toBe(false);
    expect(disabledReason(style, baseConfig, chrome, merged)).toBeUndefined();
    expect(isVisible(animation, baseConfig, chrome, merged)).toBe(true);
    expect(animation.type).toBe('switch');
    expect(animation.apply).toBeUndefined();
    const enabled = (values: Record<string, string | boolean>, env = merged) =>
      baseConfig
        .features!.filter(
          (f) => (f.id === 'tab-bar' || f.id === 'tab-anim') && matchesWhen(f.when!, baseConfig, values, env)
        )
        .map((f) => f.id)
        .sort();
    expect(enabled(chrome, separate)).toEqual([]);
    expect(enabled(chrome)).toEqual(['tab-anim', 'tab-bar']);
    expect(enabled({ ...chrome, [TAB_ANIM_ITEM_ID]: false })).toEqual(['tab-bar']);
    expect(enabled({ [TAB_STYLE_ITEM_ID]: 'classic' })).toEqual([]);
  });

  it('子菜单和浮层动画默认关闭，依赖菜单动画开关', () => {
    for (const [feature, id] of [
      ['submenu-anim', SUBMENU_ANIM_ITEM_ID],
      ['popup-anim', POPUP_ANIM_ITEM_ID],
    ]) {
      const item = findItem(baseConfig, id)!;
      expect(item).toMatchObject({ type: 'switch', default: false, showWhen: { [MENU_ANIM_ITEM_ID]: true } });
      const entry = baseConfig.features?.find((f) => f.id === feature);
      expect(entry?.when).toEqual({ [MENU_ANIM_ITEM_ID]: true, [id]: true });
    }
    const submenu = findItem(baseConfig, SUBMENU_ANIM_ITEM_ID)!;
    expect((submenu.description as Record<string, string>)['zh-CN']).toContain('眩晕');
  });

  it('主题覆盖内置 feature 时，没写 when 就继承内置的挂载条件', () => {
    const override: ThemeConfig = {
      ...theme,
      features: [{ id: 'tab-anim', options: { selector: '.x' } }],
    };
    const merged = mergeConfigs(override, baseConfig);
    expect(merged.features?.find((feature) => feature.id === 'tab-anim')).toEqual({
      id: 'tab-anim',
      options: { selector: '.x' },
      when: { [TAB_STYLE_ITEM_ID]: TAB_STYLE_CHROME, [TAB_ANIM_ITEM_ID]: true },
    });
  });

  it('主题覆盖内置 feature 时，when 为 null 可清空继承的内置条件', () => {
    const override: ThemeConfig = { ...theme, features: [{ id: 'dock-anim', when: null }] };
    const merged = mergeConfigs(override, baseConfig);
    const entry = merged.features?.find((feature) => feature.id === 'dock-anim');
    expect(entry).toEqual({ id: 'dock-anim' });
    expect(entry && 'when' in entry).toBe(false);
  });

  it('baseItemIds 只包含内置配置项', () => {
    expect([...baseItemIds(base)]).toEqual(['bullet-thread']);
    expect(baseItemIds(base).has('style')).toBe(false);
  });
});
