import { describe, expect, it } from 'vitest';
import { FeatureManager } from '@/features/manager';
import type { ThemeFeature } from '@/features/types';
import type { ThemeConfig } from '@/config/types';
import { toDisposable } from '@/lifecycle';

function config(features?: ThemeConfig['features']): ThemeConfig {
  return { tabs: [], texts: {}, ...(features ? { features } : {}) };
}

describe('FeatureManager', () => {
  it('挂载回滚和卸载时的清理异常不会影响其他功能', () => {
    const calls: string[] = [];
    const broken: ThemeFeature = {
      id: 'broken',
      mount({ disposables }) {
        disposables.add(
          toDisposable(() => {
            throw new Error('cleanup');
          })
        );
        throw new Error('startup');
      },
    };
    const manager = new FeatureManager(
      document.createElement('div'),
      new Map([
        ['broken', broken],
        ['demo', trackedFeature(calls)],
      ])
    );
    manager.sync(config([{ id: 'broken' }, { id: 'demo' }]));
    expect(manager.currentWarnings.join('')).toContain('cleanup');
    expect(manager.currentWarnings.join('')).toContain('startup');
    manager.dispose();
    expect(calls).toEqual(['mount', 'cleanup']);
  });

  it('未知 feature 只产生 warning，不影响其它功能', () => {
    const calls: string[] = [];
    const manager = new FeatureManager(document.createElement('div'), new Map([['demo', trackedFeature(calls)]]));
    manager.sync(config([{ id: 'missing' }, { id: 'demo' }]));
    expect(calls).toEqual(['mount']);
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
  it('条件从不满足到满足再失效时，依次跳过、挂载和卸载', () => {
    const calls: string[] = [];
    const manager = new FeatureManager(document.createElement('div'), new Map([['demo', trackedFeature(calls)]]));
    const cfg = { ...styleConfig, features: [{ id: 'demo', when: { style: 'm3' } }] };
    manager.sync(cfg, { style: 'fluent' });
    expect(calls).toEqual([]);
    manager.sync(cfg, { style: 'm3' });
    expect(calls).toEqual(['mount']);
    manager.sync(cfg, { style: 'fluent' });
    expect(calls).toEqual(['mount', 'cleanup']);
    manager.dispose();
  });

  it('依赖的配置项不存在时视为不可见', () => {
    const calls: string[] = [];
    const manager = new FeatureManager(document.createElement('div'), new Map([['demo', trackedFeature(calls)]]));
    manager.sync({ tabs: [], texts: {}, features: [{ id: 'demo', when: { style: 'm3' } }] }, { style: 'm3' });
    expect(calls).toEqual([]);
    manager.dispose();
  });
});

it('环境条件和强制值共同决定挂载，失败后能按原选项重挂载', () => {
  const calls: string[] = [];
  const demo: ThemeFeature = {
    id: 'demo',
    mount({ disposables, options }) {
      disposables.add(toDisposable(() => calls.push('cleanup')));
      if (options.fail) throw new Error('boom');
      calls.push('mount');
    },
  };
  const manager = new FeatureManager(document.createElement('div'), new Map([['demo', demo]]));
  const cfg = structuredClone(styleConfig);
  cfg.tabs[0].groups[0].items[0].force = { value: 'fluent', when: { 'env.dark': true } };
  const entry = { id: 'demo', when: { style: 'm3', 'env.enabled': true } };
  cfg.features = [entry];
  const env = { 'env.enabled': true };
  manager.sync(cfg, {}, { ...env, 'env.dark': true });
  expect(calls).toEqual([]);
  manager.sync(cfg, {}, env);
  manager.sync({ ...cfg, features: [{ ...entry, options: { fail: true } }] }, {}, env);
  expect(manager.currentWarnings).toEqual([expect.stringMatching(/demo.*boom/)]);
  manager.sync(cfg, {}, env);
  manager.dispose();
  expect(calls).toEqual(['mount', 'cleanup', 'cleanup', 'mount', 'cleanup']);
});
