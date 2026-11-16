import { describe, expect, it } from 'vitest';
import { defaultValues, normalizeStore, normalizeValues, pruneTheme, themeValues } from '@/store';
import { allItems } from '@/config/parse';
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
    expect(allItems(config).length).toBe(4);
  });
});
