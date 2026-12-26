import { afterEach, describe, expect, it, vi } from 'vitest';
import { BASE_NAMESPACE, loadStore, saveStore, themeValues, type Store } from '@/store';
import type { ThemeConfig } from '@/config/types';
import { loadConfig, wrap } from './fixtures';
import { parseThemeConfig } from '@/config/parse';
import { isVisible } from '@/apply/values';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('store', () => {
  const config = loadConfig();

  it('特殊键可作为普通设置 id 保存、读取和参与条件', () => {
    const { config, warnings } = parseThemeConfig(
      wrap([
        { id: '__proto__', type: 'switch', title: 'A', default: true },
        { id: 'child', type: 'switch', title: 'B', default: true, showWhen: { ['__proto__']: false } },
      ])
    );
    expect(warnings).toEqual([]);
    const values = themeValues({ A: { ['__proto__']: false } }, 'A', config);
    expect(Object.hasOwn(values, '__proto__')).toBe(true);
    expect(values.__proto__).toBe(false);
    expect(isVisible(config!.tabs[0].groups[0].items[1], config!, values)).toBe(true);
  });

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

  it('只有内核明确确认不存在才按首次安装处理，损坏的文件不能覆盖', async () => {
    const plugin = { name: 'theme-settings' } as Parameters<typeof loadStore>[0];
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    request.mockResolvedValueOnce(Response.json({ code: 404 }, { status: 202 }));
    await expect(loadStore(plugin)).resolves.toEqual({});
    expect(JSON.parse(request.mock.calls[0][1].body).path).toBe('/data/storage/petal/theme-settings/theme-settings');
    for (const response of [
      new Response(''),
      new Response(null, { status: 404 }),
      Response.json({ code: -1 }, { status: 202 }),
      Response.json(null),
      Response.json({ A: {}, B: 'nope' }),
    ]) {
      request.mockResolvedValueOnce(response);
      await expect(loadStore(plugin)).rejects.toThrow();
    }
    request.mockResolvedValueOnce(Response.json({ A: { legacy: true } }));
    await expect(loadStore(plugin)).resolves.toEqual({ A: { legacy: true } });
  });

  it('读取与保存失败可让会话识别，避免覆盖未知数据或误判为保存成功', async () => {
    const fail = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fail);
    const plugin = { saveData: fail } as unknown as Parameters<typeof loadStore>[0];
    await expect(loadStore(plugin)).rejects.toThrow('offline');
    await expect(saveStore(plugin, {})).rejects.toThrow('offline');
    fail.mockResolvedValueOnce({ code: -1, msg: 'read only' });
    await expect(saveStore(plugin, {})).rejects.toThrow('read only');
    fail.mockResolvedValueOnce(Response.json('bad json'));
    await expect(loadStore(plugin)).rejects.toThrow('设置文件格式无效');
  });

  it('读取持续挂起时会超时，写入等待由持锁的会话管理', async () => {
    vi.useFakeTimers();
    try {
      const pending = () => new Promise(() => {});
      vi.stubGlobal('fetch', pending);
      const plugin = { saveData: pending } as unknown as Parameters<typeof loadStore>[0];
      const read = expect(loadStore(plugin)).rejects.toThrow('存储请求超时');
      await vi.advanceTimersByTimeAsync(10000);
      await read;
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
