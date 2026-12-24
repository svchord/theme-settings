import { afterEach, expect, it, vi } from 'vitest';
import ThemeSettingsPlugin from '@/plugin/theme-settings-plugin';
import { dialogInstances } from '../mocks/siyuan';
import { ITEMS, wrap } from '../fixtures';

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

it('面板按需创建，重开重读配置但内容不变时复用控件，明暗与融合只更新现有控件', async () => {
  vi.useFakeTimers();
  const link = document.createElement('link');
  link.id = 'themeStyle';
  link.href = '/appearance/themes/A/theme.css';
  document.head.append(link);
  document.documentElement.setAttribute('data-frontend', 'desktop');
  const config = wrap([{ ...ITEMS[0], force: { when: { 'env.themeMode': 'dark' }, value: 'compact' } }]);
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(config)));
  vi.stubGlobal('fetch', fetchMock);
  const plugin = new ThemeSettingsPlugin({} as ConstructorParameters<typeof ThemeSettingsPlugin>[0]);
  const loadData = vi.fn(async () => ({}));
  const saveData = vi.fn(async () => ({ code: 0 }));
  Object.assign(plugin, { i18n: {}, addCommand: vi.fn(), addTopBar: vi.fn(), loadData, saveData });
  const created = vi.spyOn(document, 'createElement');
  await plugin.onload();
  try {
    expect(created.mock.calls.some(([tag]) => tag === 'select')).toBe(false);
    plugin.openPanel();
    const select = document.querySelector<HTMLSelectElement>('.b3-select')!;
    expect(select.disabled).toBe(true);
    const root = document.documentElement;
    expect(root.hasAttribute('data-theme-density')).toBe(false);
    root.setAttribute('data-theme-mode', 'dark');
    await vi.advanceTimersByTimeAsync(200);
    expect(root.getAttribute('data-theme-density')).toBe('compact');
    expect(select.disabled).toBe(true);
    document.body.classList.add('body--toolbar-hide');
    await vi.advanceTimersByTimeAsync(200);
    expect(select.disabled).toBe(false);
    expect(document.querySelector('.b3-select')).toBe(select);

    // 重开面板重读 theme-setting.json 与翻译表，内容未变不重建 DOM、不重读存储。
    plugin.openPanel();
    expect(fetchMock).toHaveBeenCalledTimes(6);
    await vi.advanceTimersByTimeAsync(0);
    expect(document.querySelector('.b3-select')).toBe(select);
    expect(loadData).toHaveBeenCalledTimes(1);
    expect(saveData).not.toHaveBeenCalled();

    link.href = '/appearance/themes/B/theme.css';
    await vi.advanceTimersByTimeAsync(200);
    expect(fetchMock).toHaveBeenCalledTimes(8);
  } finally {
    await plugin.onunload();
  }
  expect(document.querySelector('.b3-dialog')).toBeNull();
  expect(document.documentElement.hasAttribute('data-ts-tab-style')).toBe(false);
  link.href = '/appearance/themes/C/theme.css';
  await vi.advanceTimersByTimeAsync(200);
  expect(fetchMock).toHaveBeenCalledTimes(8);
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
  vi.stubGlobal('fetch', fetchMock);
  const plugin = new ThemeSettingsPlugin({} as ConstructorParameters<typeof ThemeSettingsPlugin>[0]);
  const addTopBar = vi.fn();
  const addCommand = vi.fn();
  Object.assign(plugin, {
    i18n: { loading: '正在读取主题配置…' },
    addCommand,
    addTopBar,
    loadData: vi.fn(async () => ({})),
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
  vi.stubGlobal('fetch', fetchMock);
  const plugin = new ThemeSettingsPlugin({} as ConstructorParameters<typeof ThemeSettingsPlugin>[0]);
  Object.assign(plugin, {
    i18n: {
      noConfig: { title: '当前主题未提供 theme-setting.json', description: '仅显示内置。当前主题：{theme}' },
    },
    addCommand: vi.fn(),
    addTopBar: vi.fn(),
    loadData: vi.fn(async () => ({})),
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
