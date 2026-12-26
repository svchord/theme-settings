import { describe, expect, it, vi } from 'vitest';
import { ThemeSession, type ThemeSessionHost } from '@/plugin/theme-session';
import type { LoadResult, ThemeConfig } from '@/config/types';
import type { Store } from '@/store';
import { loadConfig } from '../fixtures';
import { themeFixture } from '../config/theme-fixture';
import { parseThemeConfig } from '@/config/parse';

function setup(store: Store = {}, config: ThemeConfig = loadConfig()) {
  const host = {
    getThemeName: () => 'A',
    getEnvValues: () => ({}),
    loadStore: vi.fn(async () => store),
    saveStore: vi.fn(async (next: Store) => {
      store = next;
    }),
    loadConfig: vi.fn(async (_name: string): Promise<LoadResult> => ({ config, warnings: [] })),
    apply: vi.fn<ThemeSessionHost['apply']>(() => []),
    changed: vi.fn(),
  };
  return { host, session: new ThemeSession(host) };
}

describe('ThemeSession', () => {
  it('重试前换配置再编辑普通项不会覆盖待迁移的配色规则', async () => {
    const { host, session } = setup(
      { A: { seed: '#111111', colorScheme: 'auto' } },
      parseThemeConfig(themeFixture).config!
    );
    await session.reload();
    session.setValue('seed', '#0b57d0');
    host.saveStore.mockRejectedValueOnce(new Error('offline'));
    await session.flush();
    host.loadConfig.mockResolvedValueOnce({ config: loadConfig(), warnings: [] });
    await session.refresh();
    session.setValue('motion', false);
    await session.flush();
    await session.refresh();
    expect((await host.loadStore()).A).toEqual({ seed: '#0b57d0', colorScheme: 'tonal-spot', motion: false });
    expect(session.currentValues.colorScheme).toBe('tonal-spot');
  });

  it('保存前同一主题移除了调色板，仍按修改时的配置迁移旧风格', async () => {
    const { host, session } = setup(
      { A: { seed: '#111111', colorScheme: 'auto' } },
      parseThemeConfig(themeFixture).config!
    );
    await session.reload();
    session.setValue('seed', '#0b57d0');
    host.loadConfig.mockResolvedValueOnce({ config: null, warnings: [] });
    await session.refresh();
    await session.flush();
    expect((await host.loadStore()).A).toEqual({ seed: '#0b57d0', colorScheme: 'tonal-spot' });
  });

  it.each(['auto', 'expressive'])('切主题后重试按原主题旧种子迁移，保留外部风格 %s', async (scheme) => {
    const disk = { A: { seed: '#111111', colorScheme: 'auto' } };
    const { host, session } = setup(disk, parseThemeConfig(themeFixture).config!);
    await session.reload();
    expect(session.currentValues.colorScheme).toBe('tonal-spot');
    session.setValue('seed', '#0b57d0');
    host.saveStore.mockRejectedValueOnce(new Error('offline'));
    host.getThemeName = () => 'B';
    await session.refresh();
    expect(session.currentStorageWarning).toContain('保存设置失败');
    disk.A.colorScheme = scheme;
    await session.flush();
    host.getThemeName = () => 'A';
    await session.refresh();
    const expected = { seed: '#0b57d0', colorScheme: scheme === 'auto' ? 'tonal-spot' : scheme };
    expect((await host.loadStore()).A).toEqual(expected);
    expect(session.currentValues).toMatchObject(expected);
  });

  it('渲染异常不影响防抖保存、保存后同步或后续队列', async () => {
    vi.useFakeTimers();
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { host, session } = setup();
      await session.reload();
      host.changed.mockImplementation(() => {
        throw new Error('panel');
      });
      host.loadStore.mockResolvedValueOnce({ A: { density: 'compact' } });
      session.setValue('motion', false);
      await vi.advanceTimersByTimeAsync(200);
      expect(host.saveStore).toHaveBeenCalledOnce();
      expect(log).toHaveBeenCalledTimes(2);
      host.changed.mockReset();
      session.setValue('motion', true);
      await session.flush();
      expect(await host.loadStore()).toEqual({ A: { density: 'compact', motion: true } });
    } finally {
      log.mockRestore();
      vi.useRealTimers();
    }
  });

  it('同一批修改反复触发保存与卸载，失败也只发出一次写入', async () => {
    const { host, session } = setup();
    await session.reload();
    host.saveStore.mockRejectedValue(new Error('offline'));
    session.setValue('motion', false);
    await Promise.all([session.flush(), session.flush(), session.flush(), session.dispose()]);
    expect(host.saveStore).toHaveBeenCalledOnce();
    expect(session.currentStorageWarning).toContain('offline');
  });

  it('没有 Web Locks 时两个会话同时改不同键，保留两处编辑', async () => {
    vi.stubGlobal('navigator', {});
    try {
      const { host, session } = setup();
      const other = new ThemeSession(host);
      await Promise.all([session.reload(), other.reload()]);
      session.setValue('motion', false);
      other.setValue('density', 'compact');
      await Promise.all([session.flush(), other.flush()]);
      expect(await host.loadStore()).toEqual({ A: { motion: false, density: 'compact' } });
      expect(session.currentStorageWarning + other.currentStorageWarning).toBe('');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('无 Web Locks 时读盘期间失去占用标记，不写入也不清除其他窗口的标记', async () => {
    vi.stubGlobal('navigator', {});
    const key = 'theme-settings:store';
    try {
      const { host, session } = setup();
      await session.reload();
      session.setValue('motion', false);
      const other = Date.now() + 60_000 + ':other';
      host.loadStore.mockImplementationOnce(async () => {
        localStorage.setItem(key, other);
        return {};
      });
      await session.flush();
      expect(host.saveStore).not.toHaveBeenCalled();
      expect(localStorage.getItem(key)).toBe(other);
      expect(session.currentStorageWarning).toContain('其他窗口');
      localStorage.setItem(key, '1:expired');
      await session.flush();
      expect(await host.loadStore()).toEqual({ A: { motion: false } });
      expect(localStorage.getItem(key)).toBeNull();
    } finally {
      localStorage.removeItem(key);
      vi.unstubAllGlobals();
    }
  });

  it('等待写入超时不释放锁，旧写入确认后再合并新值', async () => {
    vi.useFakeTimers();
    let locked = false;
    const request = async (_name: string, write: () => Promise<void>) => {
      locked = true;
      try {
        await write();
      } finally {
        locked = false;
      }
    };
    vi.stubGlobal('navigator', { locks: { request } });
    try {
      const { host, session } = setup();
      await session.reload();
      let finish!: () => void;
      const save = host.saveStore.getMockImplementation()!;
      host.saveStore.mockImplementationOnce(async (data) => {
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
        await save(data);
      });
      session.setValue('motion', false);
      const first = session.flush();
      await vi.advanceTimersByTimeAsync(10000);
      await first;
      expect(session.currentStorageWarning).toContain('超时');
      expect(locked).toBe(true);
      session.setValue('density', 'compact');
      const second = session.flush();
      await vi.advanceTimersByTimeAsync(1);
      expect(host.saveStore).toHaveBeenCalledOnce();
      finish();
      await second;
      expect(locked).toBe(false);
      expect(session.currentStorageWarning).toBe('');
      expect(await host.loadStore()).toEqual({ A: { motion: false, density: 'compact' } });
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });

  it('超时后收到失败结果会更新提示，再次打开面板能保存原修改', async () => {
    vi.useFakeTimers();
    try {
      const { host, session } = setup();
      await session.reload();
      let rejectWrite!: (error: Error) => void;
      host.saveStore.mockImplementationOnce(
        () =>
          new Promise<void>((_, reject) => {
            rejectWrite = reject;
          })
      );
      session.setValue('motion', false);
      const first = session.flush();
      await vi.advanceTimersByTimeAsync(10000);
      await first;
      expect(session.currentStorageWarning).toContain('超时');
      rejectWrite(new Error('offline'));
      await vi.advanceTimersByTimeAsync(0);
      expect(session.currentStorageWarning).toContain('offline');
      session.onPanelOpen();
      await vi.advanceTimersByTimeAsync(0);
      expect(session.currentStorageWarning).toBe('');
      expect(await host.loadStore()).toEqual({ A: { motion: false } });
    } finally {
      vi.useRealTimers();
    }
  });

  it('同源窗口同时保存且暂未收到通知时，仍保留彼此修改的键', async () => {
    let queue = Promise.resolve();
    const request = vi.fn((_name: string, run: () => Promise<void>) => (queue = queue.then(run)));
    vi.stubGlobal('navigator', { locks: { request } });
    try {
      const { host, session } = setup();
      const other = new ThemeSession(host);
      await Promise.all([session.reload(), other.reload()]);
      session.setValue('motion', false);
      other.setValue('density', 'compact');
      await Promise.all([session.flush(), other.flush()]);
      expect(request).toHaveBeenCalledTimes(2);
      expect(await host.loadStore()).toEqual({ A: { motion: false, density: 'compact' } });
      expect(other.currentValues.motion).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('即使曾成功读取，写前重读失败也不能退回旧快照', async () => {
    const { host, session } = setup();
    await session.reload();
    session.setValue('motion', false);
    host.loadStore.mockRejectedValueOnce(new Error('offline'));
    await session.flush();
    expect(host.saveStore).not.toHaveBeenCalled();
    await session.flush();
    expect(host.saveStore).toHaveBeenCalledWith({ A: { motion: false } });
  });

  it('最后一次编辑 200ms 后自动保存一次，合并期间的改动', async () => {
    vi.useFakeTimers();
    try {
      const { host, session } = setup();
      await session.reload();
      session.setValue('density', 'compact');
      await vi.advanceTimersByTimeAsync(199);
      expect(host.saveStore).not.toHaveBeenCalled();
      session.setValue('motion', false);
      session.setValue('density', 'spacious');
      await vi.advanceTimersByTimeAsync(199);
      expect(host.saveStore).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(host.saveStore).toHaveBeenCalledExactlyOnceWith({ A: { density: 'spacious', motion: false } });
    } finally {
      vi.useRealTimers();
    }
  });

  it('切换主题时按分区合并已改过的键，保留其余设置', async () => {
    const { host, session } = setup({ A: { legacy: true }, B: { motion: false } });
    await session.reload();
    expect(session.currentValues.density).toBe('comfortable');
    expect(session.setValue('density', 'compact')).toBe(true);
    expect(session.setValue('menuAnim', false)).toBe(true);
    expect(host.apply.mock.lastCall?.[1]).toMatchObject({ density: 'compact', menuAnim: false });
    host.getThemeName = () => 'B';
    await session.refresh();
    expect(host.saveStore).toHaveBeenCalledExactlyOnceWith({
      __base__: { menuAnim: false },
      A: { density: 'compact', legacy: true },
      B: { motion: false },
    });
    expect(session.currentValues).toMatchObject({ density: 'comfortable', menuAnim: false, motion: false });
  });

  it('配置不可用时只展示内置项，刷新、重载和退出都不裁剪数据', async () => {
    const { host, session } = setup({ A: { seed: '#aabbcc', sideMerge: false } });
    host.loadConfig.mockResolvedValue({ config: null, warnings: ['HTTP 500'] });
    await session.reload();
    await session.reload();
    await session.dispose();
    expect(host.saveStore).not.toHaveBeenCalled();
    expect(session.currentValues.menuAnim).toBe(true);
    expect(session.currentWarnings).toEqual(['HTTP 500']);
  });

  it('配置读取出错可沿用同主题最后一份配置，切到其他主题后不能沿用', async () => {
    const { host, session } = setup({ A: { density: 'compact' }, B: { legacy: true } });
    await session.reload();
    host.loadConfig.mockResolvedValue({ config: null, warnings: ['bad JSON'] });
    await session.refresh();
    expect(session.currentValues.density).toBe('compact');
    host.getThemeName = () => 'B';
    await session.refresh();
    expect(session.currentValues.density).toBeUndefined();
    session.setValue('dockAnim', false);
    await session.flush();
    expect(host.saveStore).toHaveBeenCalledExactlyOnceWith({
      __base__: { dockAnim: false },
      A: { density: 'compact' },
      B: { legacy: true },
    });
  });

  it('切换中第二次刷新不能把 A 的配置配给 B，也不能重放过时结果', async () => {
    const { host, session } = setup({ B: { onlyB: false } });
    await session.reload();
    host.getThemeName = () => 'B';
    const config = loadConfig();
    config.tabs[0].groups[0].items = [{ id: 'onlyB', type: 'switch', title: 'B', default: true }];
    let resolve!: (result: LoadResult) => void;
    host.loadConfig.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        })
    );
    host.loadConfig.mockResolvedValueOnce({ config, warnings: [] });
    const first = session.refresh();
    await session.refresh();
    resolve({ config: loadConfig(), warnings: ['stale'] });
    await first;
    expect(session.currentValues.onlyB).toBe(false);
    expect(session.currentValues.density).toBeUndefined();
    expect(session.currentWarnings).toEqual([]);
    expect(host.saveStore).not.toHaveBeenCalled();
    expect(host.changed).toHaveBeenCalledTimes(2);
  });

  it('会话卸载后不应用尚未返回的配置', async () => {
    const { host, session } = setup();
    await session.reload();
    const late = session.refresh();
    await session.dispose();
    await late;
    expect(host.apply).toHaveBeenCalledTimes(1);
    expect(host.changed).toHaveBeenCalledTimes(1);
    expect(session.setValue('menuAnim', false)).toBe(false);
  });

  it('环境变化只重算一次，不发请求不写入强制值', async () => {
    const { host, session } = setup();
    await session.reload();
    session.updateEnv({ 'env.toolbarMerge': false });
    expect(host.loadConfig).toHaveBeenCalledTimes(1);
    expect(host.loadStore).toHaveBeenCalledTimes(1);
    expect(host.apply).toHaveBeenCalledTimes(2);
    expect(session.currentEnv).toEqual({ 'env.toolbarMerge': false });
    expect(session.currentValues.tabStyle).toBe('chrome');
    await session.dispose();
    expect(host.saveStore).not.toHaveBeenCalled();
  });

  it('读取存储失败时先保留修改，恢复后合并，不用空对象覆盖其他主题', async () => {
    const { host, session } = setup({ B: { enabled: true }, A: { motion: false } });
    host.loadStore.mockRejectedValueOnce(new Error('read')).mockRejectedValueOnce(new Error('read'));
    await session.reload();
    session.setValue('density', 'compact');
    await session.flush();
    expect(host.saveStore).not.toHaveBeenCalled();
    expect(session.currentStorageWarning).toContain('读取设置失败');
    expect(session.currentWarnings).toEqual([]);
    await session.flush();
    expect(host.saveStore).toHaveBeenCalledExactlyOnceWith({
      B: { enabled: true },
      A: { motion: false, density: 'compact' },
    });
    expect(session.currentValues.motion).toBe(false);
    expect(session.currentStorageWarning).toBe('');
  });

  it('保存失败后保留修改，与跨窗口新值合并后重试', async () => {
    const { host, session } = setup();
    await session.reload();
    session.setValue('density', 'compact');
    host.saveStore.mockRejectedValueOnce(new Error('save'));
    await session.flush();
    expect(session.currentStorageWarning).toContain('保存设置失败');
    expect(session.currentWarnings).toEqual([]);
    host.loadStore.mockResolvedValueOnce({ A: { motion: false } });
    await session.reload();
    expect(session.currentValues).toMatchObject({ density: 'compact', motion: false });
    await session.flush();
    expect(host.saveStore).toHaveBeenLastCalledWith({ A: { density: 'compact', motion: false } });
    expect(session.currentStorageWarning).toBe('');
  });

  it('onPanelOpen 重读外部新增/修改的主题 JSON，内容未变时保留 config 引用', async () => {
    const { host, session } = setup();
    host.loadConfig.mockResolvedValueOnce({ config: null, warnings: [] });
    await session.reload();
    expect(session.hasThemeConfig).toBe(false);
    expect(session.isLoadingConfig).toBe(false);

    session.onPanelOpen();
    await vi.waitFor(() => expect(session.hasThemeConfig).toBe(true));
    const loadedConfig = session.currentConfig;
    expect(loadedConfig?.tabs.some((tab) => tab.id === 'main')).toBe(true);

    session.onPanelOpen();
    await vi.waitFor(() => expect(host.loadConfig.mock.calls.length).toBe(3));
    expect(session.currentConfig).toBe(loadedConfig);
    await session.dispose();
  });

  it('一次写入完成后不再用已确认的键覆盖另一窗口的同分区修改', async () => {
    const { host, session } = setup();
    await session.reload();
    let done!: () => void;
    host.saveStore.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          done = resolve;
        })
    );
    session.setValue('motion', false);
    const slow = session.flush();
    await vi.waitFor(() => expect(host.saveStore).toHaveBeenCalled());
    session.setValue('density', 'compact');
    host.loadStore.mockResolvedValueOnce({ A: { motion: true } });
    const reload = session.reload();
    done();
    await Promise.all([slow, reload]);
    expect(host.saveStore).toHaveBeenLastCalledWith({ A: { motion: true, density: 'compact' } });
    expect(session.currentValues).toMatchObject({ motion: true, density: 'compact' });
  });

  it('慢速写入不能确认后来产生的新值，写请求依次完成', async () => {
    const { host, session } = setup();
    await session.reload();
    let done!: () => void;
    host.saveStore.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          done = resolve;
        })
    );
    session.setValue('motion', false);
    const slow = session.flush();
    await vi.waitFor(() => expect(host.saveStore).toHaveBeenCalled());
    session.setValue('motion', true);
    const next = session.flush();
    expect(host.saveStore).toHaveBeenCalledTimes(1);
    done();
    await Promise.all([slow, next]);
    expect(host.saveStore).toHaveBeenNthCalledWith(1, { A: { motion: false } });
    expect(host.saveStore).toHaveBeenNthCalledWith(2, { A: { motion: true } });
  });
});
