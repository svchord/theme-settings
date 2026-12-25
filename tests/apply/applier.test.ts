import { afterEach, describe, expect, it } from 'vitest';
import { ThemeApplier, VARS_CHANGED_EVENT } from '@/apply/applier';
import { baseConfig } from '@/config/base-config';
import { parseThemeConfig } from '@/config/parse';
import { loadConfig, wrap } from '../fixtures';

describe('ThemeApplier', () => {
  const config = loadConfig();
  afterEach(() => document.getElementById('theme-settings-vars')?.remove());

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

  it('隐藏且没有 force 时不写属性；隐藏但 force 命中时仍写', () => {
    const { config: cfgRaw } = parseThemeConfig(
      wrap([
        {
          id: 'style',
          type: 'select',
          title: 'style',
          default: 'classic',
          options: [
            { value: 'chrome', label: 'c' },
            { value: 'classic', label: 'k' },
          ],
          showWhen: { 'env.merged': true },
          apply: { kind: 'attribute', name: 'data-style' },
        },
        {
          id: 'forced',
          type: 'select',
          title: 'forced',
          default: 'chrome',
          options: [
            { value: 'chrome', label: 'c' },
            { value: 'classic', label: 'k' },
          ],
          showWhen: { 'env.merged': true },
          force: { value: 'classic', when: { 'env.merged': false } },
          apply: { kind: 'attribute', name: 'data-forced' },
        },
      ])
    );
    const cfg = cfgRaw!;
    const root = document.createElement('div');
    const applier = new ThemeApplier(root);
    applier.apply(cfg, { style: 'chrome', forced: 'chrome' }, { 'env.merged': false });
    expect(root.hasAttribute('data-style')).toBe(false);
    expect(root.getAttribute('data-forced')).toBe('classic');
    applier.apply(cfg, { style: 'chrome', forced: 'chrome' }, { 'env.merged': true });
    expect(root.getAttribute('data-style')).toBe('chrome');
    /* force 条件不成立，退回用户值 chrome = 默认值，不写属性。 */
    expect(root.hasAttribute('data-forced')).toBe(false);
  });

  it('palette 规则交给扩展，未知生成器返回 warning', () => {
    const paletteConfig = parseThemeConfig({
      tabs: [
        {
          id: 'main',
          title: 'Main',
          groups: [
            {
              items: [
                {
                  id: 'seed',
                  type: 'color',
                  title: 'Seed',
                  default: '#123456',
                  apply: { kind: 'palette', generator: 'demo' },
                },
              ],
            },
          ],
        },
      ],
    }).config!;
    const root = document.createElement('div');
    const applier = new ThemeApplier(
      root,
      new Map([['demo', { id: 'demo', generate: (seed: string) => `--seed: ${seed};` }]])
    );
    expect(applier.apply(paletteConfig, { seed: '#abcdef' })).toEqual([]);
    expect(document.getElementById('theme-settings-vars')?.textContent).toContain('--seed: #abcdef');
    applier.reset();

    const unknown = new ThemeApplier(root);
    expect(unknown.apply(paletteConfig, { seed: '#abcdef' })[0]).toContain('未知');
    unknown.reset();
  });

  it('color 的 variable 规则写自定义 hex，等于 default（含 theme 哨兵）或隐藏时不写变量', () => {
    const applier = new ThemeApplier(document.createElement('div'));
    const style = () => document.getElementById('theme-settings-vars')?.textContent ?? '';

    // bulletLineColor 默认 'theme'：跟随主色时不写变量，走 SCSS 主色兜底。
    applier.apply(baseConfig, { bulletLine: true, bulletLineColor: 'theme' });
    expect(style()).not.toContain('--ts-bullet-line-color');

    applier.apply(baseConfig, { bulletLine: true, bulletLineColor: '#e91e63' });
    expect(style()).toContain('--ts-bullet-line-color: #e91e63;');

    // 重置回 'theme'：变量被清掉；开关关掉（行隐藏）时同样不写。
    applier.apply(baseConfig, { bulletLine: true, bulletLineColor: 'theme' });
    expect(style()).not.toContain('--ts-bullet-line-color');
    applier.apply(baseConfig, { bulletLine: false, bulletLineColor: '#e91e63' });
    expect(style()).not.toContain('--ts-bullet-line-color');
    applier.reset();
  });

  it('变量写入后广播 VARS_CHANGED_EVENT', () => {
    const root = document.createElement('div');
    const applier = new ThemeApplier(root);
    let count = 0;
    const listener = () => {
      count += 1;
    };
    document.addEventListener(VARS_CHANGED_EVENT, listener);
    applier.apply(config, { density: 'compact', motion: false, 'compact-radius': 'large', accent: true });
    expect(count).toBe(1);
    const style = document.getElementById('theme-settings-vars');
    const mutations = new MutationObserver(() => {});
    mutations.observe(root, { attributes: true });
    applier.apply(config, { density: 'compact', motion: true, 'compact-radius': 'large', accent: true });
    expect(mutations.takeRecords().map((record) => record.attributeName)).toEqual(['data-theme-motion']);
    mutations.disconnect();
    expect(document.getElementById('theme-settings-vars')).toBe(style);
    expect(count).toBe(1);
    applier.reset();
    applier.reset();
    document.removeEventListener(VARS_CHANGED_EVENT, listener);
    expect(count).toBe(2);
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
