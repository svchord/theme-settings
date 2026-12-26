import { afterEach, describe, expect, it, vi } from 'vitest';
import { configUrl, loadThemeConfig, textUrl, themeNameFromHref } from '@/config/load';
import { resolveText } from '@/config/text';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('themeNameFromHref', () => {
  it('从主题样式表地址解析主题名', () => {
    expect(themeNameFromHref('/appearance/themes/My Theme/theme.css?v=3.1.0')).toBe('My Theme');
    expect(themeNameFromHref('/appearance/themes/My%20Theme/theme.css')).toBe('My Theme');
    expect(themeNameFromHref(null)).toBeNull();
  });

  it('配置地址会编码主题名', () => {
    expect(configUrl('My Theme')).toBe('/appearance/themes/My%20Theme/theme-setting.json');
    expect(textUrl('My Theme')).toBe('/appearance/themes/My%20Theme/theme-setting.i18n.json');
  });
});

describe('loadThemeConfig', () => {
  it('已收到响应头但正文挂起仍会超时', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal('fetch', async () => ({ ok: true, json: () => new Promise(() => {}) }));
      const result = loadThemeConfig('Slow');
      await vi.advanceTimersByTimeAsync(10_000);
      expect((await result).warnings.join('')).toContain('超时');
    } finally {
      vi.useRealTimers();
    }
  });

  it('同时读取配置与文案表', async () => {
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input);
      const body = url.endsWith('theme-setting.i18n.json')
        ? { 'tab.style': { default: 'Style', 'zh-CN': '风格' } }
        : {
            tabs: [
              {
                id: 'style',
                title: '$tab.style',
                groups: [
                  {
                    items: [
                      {
                        id: 'a',
                        type: 'switch',
                        title: 'A',
                        default: false,
                        apply: { kind: 'attribute', name: 'data-a' },
                      },
                    ],
                  },
                ],
              },
            ],
          };
      return Promise.resolve({ ok: true, json: async () => body } as Response);
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await loadThemeConfig('My Theme');
    expect(result.config?.tabs[0].title).toBe('$tab.style');
    expect(resolveText(result.config?.tabs[0].title, 'zh-CN', result.config?.texts)).toBe('风格');
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.map((call) => String(call[0]))).toEqual([textUrl('My Theme'), configUrl('My Theme')]);
  });

  it('服务器异常与主题未提供配置分开处理', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 500 }))
    );
    const result = await loadThemeConfig('Unavailable');
    expect(result.config).toBeNull();
    expect(result.warnings[0]).toContain('500');
  });

  it('配置请求超时中止并返回告警，不永久卡住会话', async () => {
    vi.useFakeTimers();
    try {
      vi.stubGlobal(
        'fetch',
        vi.fn(
          (_url: RequestInfo | URL, init?: RequestInit) =>
            new Promise<Response>((_resolve, reject) => {
              init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
            })
        )
      );
      const pending = loadThemeConfig('Slow');
      await vi.advanceTimersByTimeAsync(10_000);
      const result = await pending;
      expect(result.config).toBeNull();
      expect(result.warnings.join('')).toContain('超时');
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('配置缺失时返回空结果', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(() => Promise.resolve({ ok: false, status: 404, json: async () => ({}) } as Response))
    );
    await expect(loadThemeConfig('Missing')).resolves.toEqual({ config: null, warnings: [] });
  });
});
