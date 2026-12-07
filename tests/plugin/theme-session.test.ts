import { describe, expect, it } from 'vitest';
import { ThemeSession } from '@/plugin/theme-session';
import type { ThemeConfig } from '@/config/types';
import type { Store } from '@/store';
import { loadConfig } from '../fixtures';

function makeHost(theme: string, config: ThemeConfig, store: Store) {
  const applied: unknown[] = [];
  return {
    applied,
    getThemeName: () => theme,
    getEnvValues: () => ({}),
    loadStore: async () => store,
    saveStore: async (next: Store) => {
      store = next;
    },
    loadConfig: async () => ({ config, warnings: [] }),
    apply: (_config: ThemeConfig | null, values: Record<string, unknown>) => {
      applied.push(values);
      return [];
    },
  };
}

describe('ThemeSession', () => {
  it('切主题前先把旧主题的 pending 值落盘', async () => {
    const config = loadConfig();
    const store: Store = {};
    const host = makeHost('A', config, store);
    const session = new ThemeSession(host);
    await session.init();
    expect(session.currentValues.density).toBe('comfortable');

    session.setValue('density', 'compact');
    host.getThemeName = () => 'B';
    await session.refresh();

    expect(store.A.density).toBe('compact');
    expect(store.B).toBeUndefined();
  });

  it('setValue 会更新内存中的值并触发 apply', async () => {
    const config = loadConfig();
    const host = makeHost('A', config, {});
    const session = new ThemeSession(host);
    await session.init();
    expect(session.setValue('density', 'compact')).toBe(true);
    expect(session.currentValues.density).toBe('compact');
    expect(host.applied.at(-1)).toMatchObject({ density: 'compact' });
    await session.flush();
  });
});
