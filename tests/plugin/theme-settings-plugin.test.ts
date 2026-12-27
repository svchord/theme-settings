import { afterEach, expect, it, vi } from 'vitest';
import ThemeSettingsPlugin from '@/plugin/theme-settings-plugin';
import { dialogInstances } from '../mocks/siyuan';
import { ITEMS, wrap } from '../fixtures';
import { themeFixture } from '../config/theme-fixture';

vi.mock('@/features/registry', () => ({
  featureRegistry: new Map(
    ['tab-bar', 'tab-anim', 'av-tab-indicator', 'dock-anim', 'menu-anim', 'submenu-anim', 'popup-anim'].map((id) => [
      id,
      { id, mount: () => undefined },
    ])
  ),
  paletteExtensions: new Map(),
}));

afterEach(() => {
  document.getElementById('themeStyle')?.remove();
  document.documentElement.removeAttribute('data-theme-mode');
  document.documentElement.removeAttribute('data-frontend');
  document.body.classList.remove('body--toolbar-hide');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('切换设计语言时重建面板的 select 控件并释放 M3 样式', async () => {
  vi.useFakeTimers();
  const link = document.createElement('link');
  link.id = 'themeStyle';
  link.href = '/appearance/themes/A/theme.css';
  document.head.append(link);
  document.documentElement.dataset.frontend = 'desktop';
  vi.stubGlobal('fetch', async (url: string) => {
    if (String(url) === '/api/file/getFile' || String(url).endsWith('theme-setting.i18n.json')) {
      return new Response('{}');
    }
    return new Response(JSON.stringify(themeFixture));
  });
  const plugin = new ThemeSettingsPlugin({} as ConstructorParameters<typeof ThemeSettingsPlugin>[0]);
  Object.assign(plugin, {
    i18n: {},
    addCommand: vi.fn(),
    addTopBar: vi.fn(),
    saveData: vi.fn(async () => ({ code: 0 })),
  });
  await plugin.onload();
  try {
    plugin.openPanel();
    await vi.advanceTimersByTimeAsync(0);
    document.querySelector<HTMLButtonElement>('.config__panel .theme-select-trigger[aria-label="Style"]')!.click();
    document.querySelector<HTMLButtonElement>('.theme-select-menu [data-value="fluent"]')!.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(document.getElementById('theme-select-style')).toBeNull();
    expect(document.querySelector('.config__panel .theme-select-trigger[aria-label="Style"]')).toBeNull();
    const native = document.querySelector<HTMLSelectElement>('.config__panel select.b3-select[aria-label="Style"]')!;
    expect(native.value).toBe('fluent');
    native.value = 'm3';
    native.dispatchEvent(new Event('change', { bubbles: true }));
    await vi.advanceTimersByTimeAsync(0);
    expect(document.querySelector('.config__panel .theme-select-trigger[aria-label="Style"]')).not.toBeNull();
    expect(document.getElementById('theme-select-style')).not.toBeNull();
  } finally {
    await plugin.onunload();
  }
});

it('面板按需创建，重开重读配置但内容不变时复用控件，明暗与融合只更新现有控件', async () => {
  vi.useFakeTimers();
  const link = document.createElement('link');
  link.id = 'themeStyle';
  link.href = '/appearance/themes/A/theme.css';
  document.head.append(link);
  document.documentElement.setAttribute('data-frontend', 'desktop');
  const config = wrap([{ ...ITEMS[0], force: { when: { 'env.themeMode': 'dark' }, value: 'compact' } }]);
  const fetchMock = vi.fn(async (_input: string) => new Response(JSON.stringify(config)));
  vi.stubGlobal('fetch', (input: string) =>
    input === '/api/file/getFile' ? Promise.resolve(new Response('{}')) : fetchMock(input)
  );
  const plugin = new ThemeSettingsPlugin({} as ConstructorParameters<typeof ThemeSettingsPlugin>[0]);
  const saveData = vi.fn(async () => ({ code: 0 }));
  Object.assign(plugin, { i18n: {}, addCommand: vi.fn(), addTopBar: vi.fn(), saveData });
  const created = vi.spyOn(document, 'createElement');
  await plugin.onload();
  try {
    expect(created.mock.calls.some(([tag]) => tag === 'select')).toBe(false);
    plugin.openPanel();
    const select = document.querySelector<HTMLButtonElement>('.theme-select-trigger')!;
    expect(select.disabled).toBe(true);
    expect(created.mock.calls.some(([tag]) => tag === 'select')).toBe(false);
    const root = document.documentElement;
    expect(root.hasAttribute('data-theme-density')).toBe(false);
    root.setAttribute('data-theme-mode', 'dark');
    await vi.advanceTimersByTimeAsync(200);
    expect(root.getAttribute('data-theme-density')).toBe('compact');
    expect(select.disabled).toBe(true);
    document.body.classList.add('body--toolbar-hide');
    await vi.advanceTimersByTimeAsync(200);
    expect(select.disabled).toBe(false);
    expect(document.querySelector('.theme-select-trigger')).toBe(select);

    // 重开面板重读 theme-setting.json 与翻译表，内容未变不重建 DOM、不重读存储。
    plugin.openPanel();
    expect(fetchMock).toHaveBeenCalledTimes(6);
    await vi.advanceTimersByTimeAsync(0);
    expect(document.querySelector('.theme-select-trigger')).toBe(select);
    expect(saveData).not.toHaveBeenCalled();

    link.href = '/appearance/themes/B/theme.css';
    await vi.advanceTimersByTimeAsync(200);
    expect(fetchMock).toHaveBeenCalledTimes(8);
    expect(document.querySelector('.theme-select-trigger')).not.toBe(select);
  } finally {
    await plugin.onunload();
  }
  expect(document.querySelector('.b3-dialog')).toBeNull();
  expect(document.documentElement.hasAttribute('data-ts-tab-style')).toBe(false);
  link.href = '/appearance/themes/C/theme.css';
  await vi.advanceTimersByTimeAsync(200);
  expect(fetchMock).toHaveBeenCalledTimes(8);
});

it.each(['neutral', 'gm3'])('存储告警消失时不把拖动预览写回远端颜色 %s', async (colorScheme) => {
  vi.useFakeTimers();
  const link = document.createElement('link');
  link.id = 'themeStyle';
  link.href = '/appearance/themes/A/theme.css';
  document.head.append(link);
  document.documentElement.dataset.frontend = 'desktop';
  let disk = { A: { seed: '#00867c', colorScheme: 'neutral' } };
  let offline = false;
  vi.stubGlobal('fetch', async (url: string) => {
    if (url !== '/api/file/getFile') return Response.json(url.endsWith('i18n.json') ? {} : themeFixture);
    if (offline) throw new Error('offline');
    return Response.json(disk);
  });
  const plugin = new ThemeSettingsPlugin({} as ConstructorParameters<typeof ThemeSettingsPlugin>[0]);
  const saveData = vi.fn(async () => ({ code: 0 }));
  Object.assign(plugin, { i18n: {}, addCommand: vi.fn(), addTopBar: vi.fn(), saveData });
  await plugin.onload();
  try {
    plugin.openPanel();
    await vi.advanceTimersByTimeAsync(0);
    offline = true;
    await plugin.onDataChanged();
    expect(document.body.textContent).toContain('offline');
    document.querySelector<HTMLElement>('.config__side [data-name="main"]')!.click();
    const anchor = document.querySelector<HTMLButtonElement>('[aria-label="Seed"]')!;
    anchor.click();
    const hue = document.querySelector<HTMLInputElement>('.theme-settings-color-panel input[type="range"]')!;
    hue.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, bubbles: true }));
    hue.value = '80';
    hue.dispatchEvent(new Event('input'));
    offline = false;
    disk = { A: { seed: '#c55522', colorScheme } };
    await plugin.onDataChanged();
    window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
    await vi.advanceTimersByTimeAsync(300);
    expect(saveData).not.toHaveBeenCalled();
    expect(plugin['session']!.currentValues.seed).toBe('#c55522');
    expect(document.body.textContent).not.toContain('offline');
    expect(anchor.isConnected).toBe(true);
    expect(hue.disabled).toBe(colorScheme === 'gm3');
  } finally {
    await plugin.onunload();
  }
});

it.each(['close', 'pagehide', 'hidden'])('在防抖到期前主动保存 %s', async (action) => {
  vi.useFakeTimers();
  const link = document.createElement('link');
  link.id = 'themeStyle';
  link.href = '/appearance/themes/A/theme.css';
  document.head.append(link);
  document.documentElement.dataset.frontend = 'desktop';
  vi.stubGlobal('fetch', async () => Response.json({}));
  const plugin = new ThemeSettingsPlugin({} as ConstructorParameters<typeof ThemeSettingsPlugin>[0]);
  const saveData = vi.fn(async () => ({ code: 0 }));
  Object.assign(plugin, { i18n: {}, addCommand: vi.fn(), addTopBar: vi.fn(), saveData });
  await plugin.onload();
  try {
    plugin.openPanel();
    await vi.advanceTimersByTimeAsync(0);
    document.querySelector<HTMLInputElement>('.config-item .b3-switch')!.click();
    if (action === 'close') dialogInstances.at(-1)!.destroy();
    if (action === 'pagehide') window.dispatchEvent(new Event('pagehide'));
    if (action === 'hidden') {
      vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
      document.dispatchEvent(new Event('visibilitychange'));
    }
    await vi.advanceTimersByTimeAsync(1);
    expect(saveData).toHaveBeenCalledOnce();
    if (action === 'close') {
      expect(plugin['settingRows']).toHaveLength(0);
      expect(plugin['panel']!['tabs']).toHaveLength(0);
      expect(plugin['panel']!['panes'].size).toBe(0);
    }
  } finally {
    await plugin.onunload();
  }
});

it('首次读取期间打开面板，没有主题时也能从加载提示切换到最终提示', async () => {
  let release!: (response: Response) => void;
  document.documentElement.setAttribute('data-frontend', 'desktop');
  vi.stubGlobal(
    'fetch',
    vi
      .fn(async () => new Response('{}'))
      .mockImplementationOnce(
        () =>
          new Promise<Response>((resolve) => {
            release = resolve;
          })
      )
  );
  const plugin = new ThemeSettingsPlugin({} as ConstructorParameters<typeof ThemeSettingsPlugin>[0]);
  Object.assign(plugin, {
    i18n: { loading: '加载中', noTheme: { title: '无主题' } },
    addCommand: vi.fn(),
    addTopBar: vi.fn(),
  });
  const ready = plugin.onload();
  await Promise.resolve();
  plugin.openPanel();
  release(new Response('{}'));
  await ready;
  try {
    expect(document.querySelector('.b3-dialog')?.textContent).toContain('无主题');
    expect(document.querySelector('.b3-dialog')?.textContent).not.toContain('加载中');
  } finally {
    await plugin.onunload();
  }
});

it('首次配置请求未完成时顶栏入口和命令已挂载，面板显示加载态', async () => {
  const link = document.createElement('link');
  link.id = 'themeStyle';
  link.href = '/appearance/themes/A/theme.css';
  document.head.append(link);
  document.documentElement.setAttribute('data-frontend', 'desktop');
  let blocked = true;
  const releases: Array<(response: Response) => void> = [];
  const fetchMock = vi.fn((input: RequestInfo | URL) => {
    if (String(input).endsWith('theme-setting.i18n.json')) return Promise.resolve(new Response('{}'));
    if (!blocked) return Promise.resolve(new Response(JSON.stringify(wrap(ITEMS))));
    return new Promise<Response>((resolve) => {
      releases.push(resolve);
    });
  });
  vi.stubGlobal('fetch', (input: string) =>
    input === '/api/file/getFile' ? Promise.resolve(new Response('{}')) : fetchMock(input)
  );
  const plugin = new ThemeSettingsPlugin({} as ConstructorParameters<typeof ThemeSettingsPlugin>[0]);
  const addTopBar = vi.fn();
  const addCommand = vi.fn();
  Object.assign(plugin, {
    i18n: { loading: '正在读取主题配置…' },
    addCommand,
    addTopBar,
    saveData: vi.fn(async () => ({ code: 0 })),
  });
  const loading = plugin.onload();
  try {
    expect(addTopBar).toHaveBeenCalledTimes(1);
    expect(addCommand).toHaveBeenCalledTimes(1);
    plugin.openPanel();
    expect(document.querySelector('.b3-dialog')?.textContent).toContain('正在读取主题配置');
  } finally {
    blocked = false;
    for (const release of releases) release(new Response(JSON.stringify(wrap(ITEMS))));
    await loading;
    await plugin.onunload();
  }
});

it('主题无 theme-setting.json 时展示内置页与说明，补放文件后重开面板即加载', async () => {
  const link = document.createElement('link');
  link.id = 'themeStyle';
  link.href = '/appearance/themes/A/theme.css';
  document.head.append(link);
  document.documentElement.setAttribute('data-frontend', 'desktop');
  let hasFile = false;
  const themeJson = wrap(ITEMS);
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    if (String(input).endsWith('theme-setting.i18n.json')) return new Response('{}');
    return hasFile ? new Response(JSON.stringify(themeJson)) : new Response('', { status: 404 });
  });
  vi.stubGlobal('fetch', (input: string) =>
    input === '/api/file/getFile' ? Promise.resolve(new Response('{}')) : fetchMock(input)
  );
  const plugin = new ThemeSettingsPlugin({} as ConstructorParameters<typeof ThemeSettingsPlugin>[0]);
  Object.assign(plugin, {
    i18n: {
      noConfig: { title: '当前主题未提供 theme-setting.json', description: '仅显示内置。当前主题：{theme}' },
    },
    addCommand: vi.fn(),
    addTopBar: vi.fn(),
    saveData: vi.fn(async () => ({ code: 0 })),
  });
  await plugin.onload();
  try {
    plugin.openPanel();
    expect(document.querySelector('.b3-dialog')?.textContent).toContain('当前主题未提供 theme-setting.json');
    expect(document.querySelector('[data-name="__base__"]')).not.toBeNull();

    hasFile = true;
    dialogInstances.at(-1)?.destroy();
    plugin.openPanel();
    await vi.waitFor(() => expect(document.querySelector('.b3-dialog')?.textContent).toContain('Density'));
    expect(document.querySelector('[data-name="main"]')).not.toBeNull();
  } finally {
    await plugin.onunload();
  }
});
