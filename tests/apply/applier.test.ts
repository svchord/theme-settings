import { describe, expect, it } from 'vitest';
import { ThemeApplier, VARS_CHANGED_EVENT } from '@/apply/applier';
import { parseThemeConfig } from '@/config/parse';
import { loadConfig } from '../fixtures';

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

  it('变量写入后广播 VARS_CHANGED_EVENT', () => {
    const root = document.createElement('div');
    const applier = new ThemeApplier(root);
    let count = 0;
    const listener = () => {
      count += 1;
    };
    document.addEventListener(VARS_CHANGED_EVENT, listener);
    applier.apply(config, { density: 'compact', motion: false, 'compact-radius': 'large', accent: true });
    document.removeEventListener(VARS_CHANGED_EVENT, listener);
    applier.reset();
    expect(count).toBeGreaterThan(0);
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
