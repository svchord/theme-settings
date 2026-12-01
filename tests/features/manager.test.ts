import { describe, expect, it } from 'vitest';
import { FeatureManager, mergeFeatureSettings } from '@/features/manager';
import type { ThemeFeature } from '@/features/types';
import type { ThemeConfig } from '@/config/types';
import { toDisposable } from '@/lifecycle';

function config(features?: ThemeConfig['features']): ThemeConfig {
  return { tabs: [], texts: {}, ...(features ? { features } : {}) };
}

const demo: ThemeFeature = {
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
};

describe('mergeFeatureSettings', () => {
  it('把 feature 的设置合并到 place 指定的 group', () => {
    const config: ThemeConfig = { ...base, features: [{ id: 'demo', place: { tab: 'main', group: 'main' } }] };
    const { config: merged, warnings } = mergeFeatureSettings(config, new Map([['demo', demo]]));
    expect(merged.tabs[0]?.groups[0]?.items[0]?.id).toBe('demo-enabled');
    expect(warnings).toEqual([]);
  });

  it('没写 place 时警告并跳过设置项', () => {
    const config: ThemeConfig = { ...base, features: [{ id: 'demo' }] };
    const { config: merged, warnings } = mergeFeatureSettings(config, new Map([['demo', demo]]));
    expect(merged.tabs[0]?.groups[0]?.items).toEqual([]);
    expect(warnings.some((w) => w.includes('没写 place'))).toBe(true);
  });

  it('place.tab 不存在时警告并跳过，不静默落到第一个 tab', () => {
    const config: ThemeConfig = { ...base, features: [{ id: 'demo', place: { tab: 'generl' } }] };
    const { config: merged, warnings } = mergeFeatureSettings(config, new Map([['demo', demo]]));
    expect(merged.tabs[0]?.groups[0]?.items).toEqual([]);
    expect(warnings.some((w) => w.includes('generl'))).toBe(true);
  });

  it('place.group 不存在时警告并跳过', () => {
    const config: ThemeConfig = { ...base, features: [{ id: 'demo', place: { tab: 'main', group: 'nope' } }] };
    const { warnings } = mergeFeatureSettings(config, new Map([['demo', demo]]));
    expect(warnings.some((w) => w.includes('nope'))).toBe(true);
  });

  it('未知 feature id 产生警告', () => {
    const config: ThemeConfig = { ...base, features: [{ id: 'missing' }] };
    const { warnings } = mergeFeatureSettings(config, new Map());
    expect(warnings.some((w) => w.includes('missing'))).toBe(true);
  });

  it('没写 group 时落到 tab 末尾新建的组', () => {
    const config: ThemeConfig = { ...base, features: [{ id: 'demo', place: { tab: 'main' } }] };
    const { config: merged } = mergeFeatureSettings(config, new Map([['demo', demo]]));
    expect(merged.tabs[0]?.groups).toHaveLength(2);
    expect(merged.tabs[0]?.groups[1]?.id).toBe('feature-demo');
  });

  it('when 会并到 feature 设置项的 showWhen 上', () => {
    const config: ThemeConfig = {
      ...base,
      features: [{ id: 'demo', place: { tab: 'main', group: 'main' }, when: { style: 'm3' } }],
    };
    const { config: merged } = mergeFeatureSettings(config, new Map([['demo', demo]]));
    expect(merged.tabs[0]?.groups[0]?.items[0]?.showWhen).toEqual({ style: 'm3' });
  });
});

describe('FeatureManager', () => {
  it('未知 feature 只产生 warning，不影响其它功能', () => {
    const manager = new FeatureManager(document.createElement('div'), new Map());
    manager.sync(config([{ id: 'missing' }]));
    expect(manager.currentWarnings).toContain('未知主题功能 "missing"');
    manager.dispose();
  });

  it('相同配置不会重复 mount，移除或卸载会 cleanup', () => {
    const calls: string[] = [];
    const tracked: ThemeFeature = {
      id: 'demo',
      mount({ options, disposables }) {
        calls.push(`mount:${JSON.stringify(options)}`);
        disposables.add(toDisposable(() => calls.push('cleanup')));
      },
    };
    const manager = new FeatureManager(document.createElement('div'), new Map([['demo', tracked]]));
    manager.sync(config([{ id: 'demo', options: { foo: 1 } }]));
    manager.sync(config([{ id: 'demo', options: { foo: 1 } }]));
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
    manager.sync(config([{ id: 'broken' }]));
    expect(manager.currentWarnings.some((warning) => warning.includes('broken'))).toBe(true);
    manager.dispose();
  });
});

/* when 条件也归 FeatureManager 管，放在同一个文件里避免同一模块散成两处。 */
const styleConfig: ThemeConfig = {
  tabs: [
    {
      id: 'general',
      title: 'General',
      groups: [
        {
          id: 'appearance',
          items: [
            {
              id: 'style',
              type: 'select',
              title: 'Style',
              default: 'm3',
              options: [
                { value: 'm3', label: 'M3' },
                { value: 'fluent', label: 'Fluent' },
              ],
            },
          ],
        },
      ],
    },
  ],
  texts: {},
};

function trackedFeature(calls: string[]): ThemeFeature {
  return {
    id: 'demo',
    mount({ disposables }) {
      calls.push('mount');
      disposables.add(toDisposable(() => calls.push('cleanup')));
    },
  };
}

describe('FeatureManager when 条件', () => {
  it('条件不满足时不挂载', () => {
    const calls: string[] = [];
    const manager = new FeatureManager(document.createElement('div'), new Map([['demo', trackedFeature(calls)]]));
    manager.sync({ ...styleConfig, features: [{ id: 'demo', when: { style: 'm3' } }] }, () => ({ style: 'fluent' }));
    expect(calls).toEqual([]);
    manager.dispose();
  });

  it('条件满足时挂载', () => {
    const calls: string[] = [];
    const manager = new FeatureManager(document.createElement('div'), new Map([['demo', trackedFeature(calls)]]));
    manager.sync({ ...styleConfig, features: [{ id: 'demo', when: { style: 'm3' } }] }, () => ({ style: 'm3' }));
    expect(calls).toEqual(['mount']);
    manager.dispose();
  });

  it('条件从满足变为不满足时卸载', () => {
    const calls: string[] = [];
    const manager = new FeatureManager(document.createElement('div'), new Map([['demo', trackedFeature(calls)]]));
    const config: ThemeConfig = { ...styleConfig, features: [{ id: 'demo', when: { style: 'm3' } }] };
    let values = { style: 'm3' };
    manager.sync(config, () => values);
    values = { style: 'fluent' };
    manager.sync(config, () => values);
    expect(calls).toEqual(['mount', 'cleanup']);
    manager.dispose();
  });

  it('依赖的配置项不存在时视为不可见', () => {
    const calls: string[] = [];
    const manager = new FeatureManager(document.createElement('div'), new Map([['demo', trackedFeature(calls)]]));
    manager.sync({ tabs: [], texts: {}, features: [{ id: 'demo', when: { style: 'm3' } }] }, () => ({ style: 'm3' }));
    expect(calls).toEqual([]);
    manager.dispose();
  });
});
