import { describe, expect, it } from 'vitest';
import { baseItemIds, mergeConfigs } from '@/config/merge';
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

  it('baseItemIds 只包含内置配置项', () => {
    expect([...baseItemIds(base)]).toEqual(['bullet-thread']);
    expect(baseItemIds(base).has('style')).toBe(false);
  });
});
