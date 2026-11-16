import { describe, expect, it } from 'vitest';
import { FeatureManager, mergeFeatureSettings } from '@/features/manager';
import type { ThemeFeature } from '@/features/types';
import type { ThemeConfig } from '@/config/types';

function config(features?: ThemeConfig['features']): ThemeConfig {
  return { tabs: [], texts: {}, ...(features ? { features } : {}) };
}

describe('mergeFeatureSettings', () => {
  it('把启用 feature 的设置合并到第一个页签', () => {
    const feature: ThemeFeature = {
      id: 'demo',
      title: 'Demo',
      settings: [{ id: 'demo-enabled', type: 'switch', title: 'Demo toggle', default: true }],
      mount() {
        return () => undefined;
      },
    };
    const base: ThemeConfig = {
      tabs: [{ id: 'main', title: 'Main', groups: [{ id: 'main', items: [] }] }],
      texts: {},
      features: { demo: { tab: 'main', group: 'main' } },
    };
    const merged = mergeFeatureSettings(base, new Map([['demo', feature]]));
    expect(merged.tabs[0].groups[0].items[0].id).toBe('demo-enabled');
  });
});

describe('FeatureManager', () => {
  it('未知 feature 只产生 warning，不影响其它功能', () => {
    const manager = new FeatureManager(document.createElement('div'), new Map());
    manager.sync(config({ missing: {} }));
    expect(manager.currentWarnings).toContain('未知主题功能 "missing"');
    manager.dispose();
  });

  it('相同配置不会重复 mount，移除或卸载会 cleanup', () => {
    const calls: string[] = [];
    const demo: ThemeFeature = {
      id: 'demo',
      mount({ options }) {
        calls.push(`mount:${JSON.stringify(options)}`);
        return () => calls.push('cleanup');
      },
    };
    const manager = new FeatureManager(document.createElement('div'), new Map([['demo', demo]]));
    manager.sync(config({ demo: { foo: 1 } }));
    manager.sync(config({ demo: { foo: 1 } }));
    expect(calls).toEqual(['mount:{"foo":1}']);
    manager.sync(config());
    expect(calls).toEqual(['mount:{"foo":1}', 'cleanup']);
    manager.dispose();
  });

  it('feature mount 抛错时记录 warning', () => {
    const broken: ThemeFeature = {
      id: 'broken',
      mount() {
        throw new Error('boom');
      },
    };
    const manager = new FeatureManager(document.createElement('div'), new Map([['broken', broken]]));
    manager.sync(config({ broken: {} }));
    expect(manager.currentWarnings.some((warning) => warning.includes('broken'))).toBe(true);
    manager.dispose();
  });
});
