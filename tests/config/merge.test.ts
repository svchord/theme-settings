import { describe, expect, it } from 'vitest';
import {
  baseConfig,
  baseItemIds,
  mergeConfigs,
  MENU_ANIM_ITEM_ID,
  POPUP_MOTION_ITEM_ID,
  SUBMENU_ANIM_ITEM_ID,
  TAB_ANIM_ITEM_ID,
  TAB_STYLE_CHROME,
  TAB_STYLE_ITEM_ID,
} from '@/config/merge';
import { ENV_TOOLBAR_MERGE } from '@/env';
import type { ThemeConfig } from '@/config/types';

const theme: ThemeConfig = {
  title: 'Theme',
  tabs: [{ id: 'general', title: 'General', groups: [{ id: 'g', items: [] }] }],
  features: [{ id: 'ripple', place: { tab: 'general' } }],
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

  it('同 id 的 tab 用主题的，不重复追加', () => {
    const same: ThemeConfig = { ...theme, tabs: [{ id: '__base__', title: 'Mine', groups: [] }] };
    const merged = mergeConfigs(same, base);
    expect(merged.tabs).toHaveLength(1);
    expect(merged.tabs[0]?.title).toBe('Mine');
  });

  it('features 与 texts 取并集，同 id 主题覆盖内置', () => {
    const overlap: ThemeConfig = {
      ...theme,
      features: [...(theme.features ?? []), { id: 'vertical-tabs', options: { x: 1 } }],
      texts: { ...theme.texts, b: 'Theme B' },
    };
    const merged = mergeConfigs(overlap, base);
    expect(merged.features).toEqual([
      { id: 'ripple', place: { tab: 'general' } },
      { id: 'vertical-tabs', options: { x: 1 } },
    ]);
    expect(merged.texts).toEqual({ a: 'A', b: 'Theme B' });
  });

  it('tab-bar 的挂载条件跟着 tabStyle 开关，classic 时整块卸载', () => {
    const entry = baseConfig.features?.find((feature) => feature.id === 'tab-bar');
    expect(entry?.when).toEqual({ [TAB_STYLE_ITEM_ID]: TAB_STYLE_CHROME });
    /* 条件依赖的配置项必须真的在面板里，否则 isVisible 会一直判为不可见，
     * feature 永不挂载。 */
    expect(baseItemIds().has(TAB_STYLE_ITEM_ID)).toBe(true);
  });

  it('tab-anim 同时依赖 tabStyle=chrome 与 tabAnim 开关', () => {
    const entry = baseConfig.features?.find((feature) => feature.id === 'tab-anim');
    expect(entry?.when).toEqual({ [TAB_STYLE_ITEM_ID]: TAB_STYLE_CHROME, [TAB_ANIM_ITEM_ID]: true });
    /* 同样：条件依赖的配置项必须真的在面板里。 */
    expect(baseItemIds().has(TAB_ANIM_ITEM_ID)).toBe(true);
  });

  it('tabStyle 依赖顶栏融合时禁用而不是隐藏', () => {
    const item = [...(baseConfig.tabs[0]?.groups.flatMap((group) => group.items) ?? [])].find(
      (candidate) => candidate.id === TAB_STYLE_ITEM_ID
    );
    /* 藏起来就找不到了：用户需要知道这个选项存在、现在为什么选不了。 */
    expect(item?.showWhen).toBeUndefined();
    expect(item?.disabledWhen?.when).toEqual({ [ENV_TOOLBAR_MERGE]: false });
    expect(item?.disabledWhen?.reason).toBeTruthy();
    /* 禁用只是「不能改」，实际生效值仍要钉成 classic。 */
    expect(item?.force).toEqual({ value: 'classic', when: { [ENV_TOOLBAR_MERGE]: false } });
  });

  it('tab-anim 的开关只在 chrome 下可见', () => {
    const item = [...(baseConfig.tabs[0]?.groups.flatMap((group) => group.items) ?? [])].find(
      (candidate) => candidate.id === TAB_ANIM_ITEM_ID
    );
    expect(item?.showWhen).toEqual({ [TAB_STYLE_ITEM_ID]: TAB_STYLE_CHROME, [ENV_TOOLBAR_MERGE]: true });
  });

  it('tab-anim 开关默认开，语义是选插件过渡而非宿主过渡', () => {
    const item = [...(baseConfig.tabs[0]?.groups.flatMap((group) => group.items) ?? [])].find(
      (candidate) => candidate.id === TAB_ANIM_ITEM_ID
    );
    expect(item?.type).toBe('switch');
    expect(item?.default).toBe(true);
    /* 开关只管挂载，不写属性：关掉时 feature 整个卸载，
     * 宿主自己的 transition 就恢复了，不需要额外的 CSS 分支。 */
    expect(item?.apply).toBeUndefined();
  });

  it('submenu-anim 依赖 menuAnim，默认关闭并带眩晕提示', () => {
    const item = [...(baseConfig.tabs[0]?.groups.flatMap((group) => group.items) ?? [])].find(
      (candidate) => candidate.id === SUBMENU_ANIM_ITEM_ID
    );
    expect(item?.type).toBe('switch');
    expect(item?.default).toBe(false);
    expect(item?.showWhen).toEqual({ [MENU_ANIM_ITEM_ID]: true });
    expect((item?.description as Record<string, string> | undefined)?.['zh-CN']).toContain('眩晕');

    const entry = baseConfig.features?.find((feature) => feature.id === 'submenu-anim');
    expect(entry?.when).toEqual({ [MENU_ANIM_ITEM_ID]: true, [SUBMENU_ANIM_ITEM_ID]: true });
  });

  it('popup-motion 依赖 menuAnim，默认关闭', () => {
    const item = [...(baseConfig.tabs[0]?.groups.flatMap((group) => group.items) ?? [])].find(
      (candidate) => candidate.id === POPUP_MOTION_ITEM_ID
    );
    expect(item?.type).toBe('switch');
    expect(item?.default).toBe(false);
    expect(item?.showWhen).toEqual({ [MENU_ANIM_ITEM_ID]: true });

    const entry = baseConfig.features?.find((feature) => feature.id === 'popup-motion');
    expect(entry?.when).toEqual({ [MENU_ANIM_ITEM_ID]: true, [POPUP_MOTION_ITEM_ID]: true });
  });

  it('主题覆盖内置 feature 时，没写 when 就继承内置的挂载条件', () => {
    const override: ThemeConfig = {
      ...theme,
      features: [{ id: 'tab-bar', options: { selector: '.x' } }],
    };
    const merged = mergeConfigs(override, baseConfig);
    expect(merged.features?.find((feature) => feature.id === 'tab-bar')).toEqual({
      id: 'tab-bar',
      options: { selector: '.x' },
      when: { [TAB_STYLE_ITEM_ID]: TAB_STYLE_CHROME },
    });
  });

  it('baseItemIds 只包含内置配置项', () => {
    expect([...baseItemIds(base)]).toEqual(['bullet-thread']);
    expect(baseItemIds(base).has('style')).toBe(false);
  });
});
