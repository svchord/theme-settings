import { describe, expect, it } from 'vitest';
import {
  BASE_NAMESPACE,
  defaultValues,
  normalizeStore,
  normalizeValues,
  pruneBase,
  pruneTheme,
  themeValues,
  type Store,
} from '@/store';
import type { ThemeConfig } from '@/config/types';
import { loadConfig } from './fixtures';

describe('store', () => {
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

  it('按主题保留值并丢弃非法结构', () => {
    const store = normalizeStore({ A: { density: 'compact' }, B: 'nope' });
    expect(store.A).toEqual({ density: 'compact' });
    expect('B' in store).toBe(false);
    expect(normalizeStore(null)).toEqual({});
  });

  it('themeValues 无该主题记录时回退默认', () => {
    expect(themeValues({}, 'X', config)).toEqual(defaultValues(config));
  });

  it('pruneTheme 裁掉配置中已删除的键', () => {
    const store = { A: { density: 'compact', old: true } };
    expect(pruneTheme(store, 'A', config)).toBe(true);
    expect('old' in store.A).toBe(false);
  });
});

/* 内置配置项的值放在 BASE_NAMESPACE 桶里跨主题共享，和主题桶互不覆盖。 */
const nsConfig: ThemeConfig = {
  tabs: [
    {
      id: 'general',
      title: 'General',
      groups: [
        {
          id: 'g',
          items: [
            { id: 'style', type: 'select', title: 'S', default: 'm3', options: [{ value: 'm3', label: 'M3' }] },
            { id: 'bullet-thread', type: 'switch', title: 'B', default: true },
          ],
        },
      ],
    },
  ],
  texts: {},
};

const baseIds = new Set(['bullet-thread']);

describe('内置命名空间', () => {
  it('内置值与主题值合并后一起返回', () => {
    const store: Store = { [BASE_NAMESPACE]: { 'bullet-thread': false }, 'Rem Craft Dev': { style: 'm3' } };
    const values = themeValues(store, 'Rem Craft Dev', nsConfig, baseIds);
    expect(values['bullet-thread']).toBe(false);
    expect(values['style']).toBe('m3');
  });

  it('切主题或没有主题名时内置值都还在', () => {
    const store: Store = { [BASE_NAMESPACE]: { 'bullet-thread': false } };
    expect(themeValues(store, 'Other Theme', nsConfig, baseIds)['bullet-thread']).toBe(false);
    expect(themeValues(store, null, nsConfig, baseIds)['bullet-thread']).toBe(false);
  });

  it('主题桶不会覆盖内置桶的值', () => {
    const store: Store = { [BASE_NAMESPACE]: { 'bullet-thread': false }, 'Rem Craft Dev': { 'bullet-thread': true } };
    expect(themeValues(store, 'Rem Craft Dev', nsConfig, baseIds)['bullet-thread']).toBe(false);
  });

  it('pruneBase 清掉内置配置已删除的键', () => {
    const store: Store = { [BASE_NAMESPACE]: { 'bullet-thread': true, gone: true } };
    expect(pruneBase(store, new Set(['bullet-thread']))).toBe(true);
    expect(store[BASE_NAMESPACE]).toEqual({ 'bullet-thread': true });
  });
});
