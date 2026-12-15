import { describe, expect, it, vi } from 'vitest';
import { BASE_NAMESPACE, defaultValues, normalizeStore, loadStore, saveStore, themeValues, type Store } from '@/store';
import type { ThemeConfig } from '@/config/types';
import { loadConfig } from './fixtures';

describe('store', () => {
  const config = loadConfig();

  it('丢弃未知 id 与非法取值', () => {
    const values = themeValues({ A: { density: 'compact', ghost: 'x', motion: 'nope', accent: true } }, 'A', config);
    expect(values.density).toBe('compact');
    expect(values.motion).toBe(true);
    expect(values.accent).toBe(true);
    expect('ghost' in values).toBe(false);
  });

  it('null 输入回退默认', () => {
    expect(themeValues({}, null, config)).toMatchObject({ density: 'comfortable', motion: true, accent: false });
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

  it('读取与保存失败可让会话识别，避免覆盖未知数据或误判为保存成功', async () => {
    const fail = vi.fn().mockRejectedValue(new Error('offline'));
    const plugin = { loadData: fail, saveData: fail } as unknown as Parameters<typeof loadStore>[0];
    await expect(loadStore(plugin)).rejects.toThrow('offline');
    await expect(saveStore(plugin, {})).rejects.toThrow('offline');
    fail.mockResolvedValueOnce({ code: -1, msg: 'read only' });
    await expect(saveStore(plugin, {})).rejects.toThrow('read only');
    fail.mockResolvedValueOnce('bad json');
    await expect(loadStore(plugin)).rejects.toThrow('设置文件格式无效');
  });

  it('宿主读写持续挂起时不会永久阻塞', async () => {
    vi.useFakeTimers();
    try {
      const pending = () => new Promise(() => {});
      const plugin = { loadData: pending, saveData: pending } as unknown as Parameters<typeof loadStore>[0];
      const read = expect(loadStore(plugin)).rejects.toThrow('存储请求超时');
      const write = expect(saveStore(plugin, {})).rejects.toThrow('存储请求超时');
      await vi.advanceTimersByTimeAsync(10000);
      await Promise.all([read, write]);
    } finally {
      vi.useRealTimers();
    }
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
});
