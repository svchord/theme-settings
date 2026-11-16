import { describe, expect, it } from 'vitest';
import { isVisible, resolveValue } from '@/apply/values';
import { allItems, parseThemeConfig } from '@/config/parse';
import { ITEMS, loadConfig, wrap } from '../fixtures';

describe('resolveValue', () => {
  const config = loadConfig();

  it('非法取值回退默认值', () => {
    const density = allItems(config)[0];
    expect(resolveValue(density, { density: 'nope' })).toBe('comfortable');
    expect(resolveValue(density, { density: 'compact' })).toBe('compact');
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

  it('依赖项本身不可见时，下游也隐藏', () => {
    const { config: nested } = parseThemeConfig(
      wrap([
        ITEMS[2],
        {
          id: 'child',
          type: 'switch',
          title: 'child',
          default: false,
          showWhen: { 'compact-radius': 'medium' },
          apply: { kind: 'attribute', name: 'data-child' },
        },
      ])
    );
    const child = allItems(nested!).find((item) => item.id === 'child')!;
    expect(isVisible(child, nested!, { density: 'comfortable' })).toBe(false);
  });
});
