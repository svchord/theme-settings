import { allItems } from '@/config/items';
import { describe, expect, it } from 'vitest';
import { effectiveValue, forcedValue, disabledReason, isVisible, resolveValue } from '@/apply/values';
import { parseThemeConfig } from '@/config/parse';
import { ITEMS, loadConfig, wrap } from '../fixtures';

describe('resolveValue', () => {
  const config = loadConfig();

  it('非法取值回退默认值', () => {
    const density = allItems(config)[0];
    expect(resolveValue(density, { density: 'nope' })).toBe('comfortable');
    expect(resolveValue(density, { density: 'compact' })).toBe('compact');
  });
});

describe('env 条件与 force', () => {
  it('同一轮显隐和强制条件引用相同上游只求值一次，下一轮读取新值', () => {
    const items = Array.from({ length: 14 }, (_, index) => {
      const when = { ['x' + (index - 1)]: true };
      return {
        id: 'x' + index,
        title: 'X',
        type: 'switch',
        default: index === 0,
        ...(index && { showWhen: when, force: { when, value: true } }),
      };
    });
    const { config, warnings } = parseThemeConfig(wrap(items));
    expect(warnings).toEqual([]);
    const last = allItems(config!).at(-1)!;
    let reads = 0;
    const values = {
      get x0() {
        return ++reads === 1;
      },
    };
    expect(effectiveValue(last, config!, values)).toBe(true);
    expect(reads).toBe(1);
    expect(effectiveValue(last, config!, values)).toBe(false);
    expect(reads).toBe(2);
  });

  it('颜色条件按 HEX 比较，十六进制形式的普通选项仍区分大小写', () => {
    const { config, warnings } = parseThemeConfig(
      wrap([
        { id: 'c', type: 'color', title: 'Color', default: '#AA0011', apply: { kind: 'variable', name: '--Case' } },
        {
          id: 's',
          type: 'select',
          title: 'Style',
          default: '#aa0011',
          options: [{ value: '#AA0011' }, { value: '#aa0011' }],
        },
        {
          id: 'a',
          type: 'switch',
          title: 'A',
          default: true,
          showWhen: { c: ['#AA0011', '#BB0011'] },
          disabledWhen: { when: { s: '#AA0011' }, reason: 'locked' },
        },
      ])
    );
    expect(warnings).toEqual([]);
    const item = allItems(config!)[2];
    expect(isVisible(item, config!, { c: '#bb0011' })).toBe(true);
    expect(disabledReason(item, config!, {})).toBeUndefined();
    expect(disabledReason(item, config!, { s: '#AA0011' })).toBe('locked');
  });

  it('env.* 从环境值读取，不看配置项', () => {
    const { config: cfgRaw } = parseThemeConfig(
      wrap([
        {
          id: 'a',
          type: 'switch',
          title: 'a',
          default: false,
          showWhen: { 'env.merged': true },
          apply: { kind: 'attribute', name: 'data-a' },
        },
      ])
    );
    const cfg = cfgRaw!;
    const item = allItems(cfg)[0];
    expect(isVisible(item, cfg!, {}, { 'env.merged': true })).toBe(true);
    expect(isVisible(item, cfg!, {}, { 'env.merged': false })).toBe(false);
    /* 环境值缺失按不可见处理，不能当成 true。 */
    expect(isVisible(item, cfg!, {})).toBe(false);
  });

  it('force 命中时覆盖用户值，且不改动存储值', () => {
    const { config: cfgRaw } = parseThemeConfig(
      wrap([
        {
          id: 'style',
          type: 'select',
          title: 'style',
          default: 'chrome',
          options: [
            { value: 'chrome', label: 'c' },
            { value: 'classic', label: 'k' },
          ],
          force: { value: 'classic', when: { 'env.merged': false } },
          apply: { kind: 'attribute', name: 'data-style' },
        },
      ])
    );
    const cfg = cfgRaw!;
    const item = allItems(cfg)[0];
    const values = { style: 'chrome' };
    expect(forcedValue(item, cfg!, values, { 'env.merged': false })).toBe('classic');
    expect(effectiveValue(item, cfg!, values, { 'env.merged': false })).toBe('classic');
    /* 条件不成立时回到用户选择，存储值始终没被改写。 */
    expect(forcedValue(item, cfg!, values, { 'env.merged': true })).toBeUndefined();
    expect(effectiveValue(item, cfg!, values, { 'env.merged': true })).toBe('chrome');
    expect(values.style).toBe('chrome');
  });

  it('force 支持多条规则，按顺序命中第一条匹配的', () => {
    const { config: cfgRaw, warnings } = parseThemeConfig(
      wrap([
        {
          id: 'style',
          type: 'select',
          title: 'style',
          default: 'chrome',
          options: [
            { value: 'chrome', label: 'c' },
            { value: 'classic', label: 'k' },
            { value: 'silk', label: 's' },
          ],
          force: [
            { value: 'classic', when: { 'env.toolbarMerge': false } },
            { value: 'silk', when: { 'env.themeMode': 'dark' } },
          ],
          apply: { kind: 'attribute', name: 'data-style' },
        },
      ])
    );
    expect(warnings).toEqual([]);
    const cfg = cfgRaw!;
    const item = allItems(cfg)[0];
    expect(forcedValue(item, cfg, {}, { 'env.toolbarMerge': false, 'env.themeMode': 'dark' })).toBe('classic');
    expect(forcedValue(item, cfg, {}, { 'env.toolbarMerge': true, 'env.themeMode': 'dark' })).toBe('silk');
    expect(forcedValue(item, cfg, {}, { 'env.toolbarMerge': true, 'env.themeMode': 'light' })).toBeUndefined();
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
    const { config: nested, warnings } = parseThemeConfig(
      wrap([
        ITEMS[0],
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
    expect(warnings).toEqual([]);
    const child = allItems(nested!).find((item) => item.id === 'child')!;
    expect(isVisible(child, nested!, { density: 'comfortable' })).toBe(false);
    expect(isVisible(child, nested!, { density: 'compact' })).toBe(true);
  });
});

describe('disabledWhen', () => {
  const build = () =>
    parseThemeConfig(
      wrap([
        {
          id: 'merge',
          type: 'switch',
          title: 'merge',
          default: false,
          apply: { kind: 'attribute', name: 'data-merge' },
        },
        {
          id: 'style',
          type: 'select',
          title: 'style',
          default: 'chrome',
          options: [
            { value: 'chrome', label: 'Chrome' },
            { value: 'classic', label: 'Classic' },
          ],
          disabledWhen: { when: { merge: false }, reason: '需要开启融合' },
          apply: { kind: 'attribute', name: 'data-style' },
        },
      ])
    ).config!;

  it('条件命中时禁用，条件恢复后解除', () => {
    const cfg = build();
    const style = allItems(cfg).find((item) => item.id === 'style')!;
    expect(disabledReason(style, cfg, { merge: false })).not.toBeUndefined();
    expect(disabledReason(style, cfg, { merge: true })).toBeUndefined();
  });

  it('env.* 条件同样生效，缺失按不命中处理', () => {
    const { config } = parseThemeConfig(
      wrap([
        {
          id: 'style',
          type: 'select',
          title: 'style',
          default: 'chrome',
          options: [{ value: 'chrome', label: 'Chrome' }],
          disabledWhen: { when: { 'env.merged': false }, reason: '需要开启融合' },
          apply: { kind: 'attribute', name: 'data-style' },
        },
      ])
    );
    const item = allItems(config!)[0];
    expect(disabledReason(item, config!, {}, { 'env.merged': false })).not.toBeUndefined();
    expect(disabledReason(item, config!, {}, { 'env.merged': true })).toBeUndefined();
    expect(disabledReason(item, config!, {})).toBeUndefined();
  });

  it('被 force 钉住的依赖项按钉住后的值参与条件判断', () => {
    const { config } = parseThemeConfig(
      wrap([
        {
          id: 'merge',
          type: 'switch',
          title: 'merge',
          default: true,
          apply: { kind: 'attribute', name: 'data-merge' },
        },
        {
          id: 'style',
          type: 'select',
          title: 'style',
          default: 'chrome',
          options: [
            { value: 'chrome', label: 'Chrome' },
            { value: 'classic', label: 'Classic' },
          ],
          force: { value: 'classic', when: { merge: false } },
          apply: { kind: 'attribute', name: 'data-style' },
        },
        {
          id: 'child',
          type: 'switch',
          title: 'child',
          default: false,
          showWhen: { style: 'chrome' },
          apply: { kind: 'attribute', name: 'data-child' },
        },
      ])
    );
    const cfg = config!;
    const child = allItems(cfg).find((item) => item.id === 'child')!;
    const style = allItems(cfg).find((item) => item.id === 'style')!;
    /* 存储值一直是 chrome；force 命中后下游必须看到 classic，否则 feature 还按
       chrome 挂着，属性却已经写成 classic。 */
    expect(effectiveValue(style, cfg, { merge: true })).toBe('chrome');
    expect(isVisible(child, cfg, { merge: true })).toBe(true);
    expect(effectiveValue(style, cfg, { merge: false })).toBe('classic');
    expect(isVisible(child, cfg, { merge: false })).toBe(false);
  });

  it('force 互相依赖成环时不递归爆栈', () => {
    const { config } = parseThemeConfig(
      wrap([
        {
          id: 'a',
          type: 'switch',
          title: 'a',
          default: false,
          force: { value: true, when: { b: true } },
          apply: { kind: 'attribute', name: 'data-a' },
        },
        {
          id: 'b',
          type: 'switch',
          title: 'b',
          default: false,
          force: { value: true, when: { a: true } },
          apply: { kind: 'attribute', name: 'data-b' },
        },
      ])
    );
    const cfg = config!;
    const a = allItems(cfg).find((item) => item.id === 'a')!;
    expect(effectiveValue(a, cfg, {})).toBe(false);
  });

  it('没写 disabledWhen 的项永远不禁用', () => {
    const cfg = loadConfig();
    expect(allItems(cfg).every((item) => !disabledReason(item, cfg, {}))).toBe(true);
  });

  it('reason 缺失的 disabledWhen 被丢弃并给出警告', () => {
    const { config, warnings } = parseThemeConfig(
      wrap([
        {
          id: 'style',
          type: 'select',
          title: 'style',
          default: 'chrome',
          options: [{ value: 'chrome', label: 'Chrome' }],
          disabledWhen: { when: { merge: false } },
          apply: { kind: 'attribute', name: 'data-style' },
        },
      ])
    );
    expect(allItems(config!)[0].disabledWhen).toBeUndefined();
    expect(warnings.some((line) => line.includes('disabledWhen'))).toBe(true);
  });
});
