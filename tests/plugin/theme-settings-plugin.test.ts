import { afterEach, expect, it, vi } from 'vitest';
import ThemeSettingsPlugin from '@/plugin/theme-settings-plugin';
import { ITEMS, wrap } from '../fixtures';

vi.mock('@/features/registry', () => ({
  themeFeatures: new Map(),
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

it('面板按需创建，明暗与融合只更新现有控件，不重复请求主题配置', async () => {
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
    plugin.openPanel();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(loadData).toHaveBeenCalledTimes(1);
    expect(saveData).not.toHaveBeenCalled();
    link.href = '/appearance/themes/B/theme.css';
    await vi.advanceTimersByTimeAsync(200);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  } finally {
    await plugin.onunload();
  }
  expect(document.querySelector('.b3-dialog')).toBeNull();
  expect(document.documentElement.hasAttribute('data-ts-tab-style')).toBe(false);
  link.href = '/appearance/themes/C/theme.css';
  await vi.advanceTimersByTimeAsync(200);
  expect(fetchMock).toHaveBeenCalledTimes(4);
});
