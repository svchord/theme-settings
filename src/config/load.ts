import { withTimeout } from '../timeout';
import type { LoadResult } from './types';
import { parseThemeConfig } from './parse';
import { parseTextTable } from './text';

export function configUrl(themeName: string): string {
  return `/appearance/themes/${encodeURIComponent(themeName)}/theme-setting.json`;
}

export function textUrl(themeName: string): string {
  return `/appearance/themes/${encodeURIComponent(themeName)}/theme-setting.i18n.json`;
}

export function themeNameFromHref(href: string | null): string | null {
  if (!href) return null;
  const match = href.match(/\/appearance\/themes\/([^/]+)\/theme\.css/);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function fetchJson(url: string) {
  return withTimeout(async (signal) => {
    const response = await fetch(url, { cache: 'no-store', signal });
    const raw: unknown = response.ok ? await response.json() : null;
    return { response, raw };
  }, '请求超时（10000ms）');
}

export async function loadThemeConfig(themeName: string): Promise<LoadResult> {
  const texts = fetchJson(textUrl(themeName))
    .then(({ raw }) => parseTextTable(raw))
    .catch(() => ({}));
  try {
    const { response, raw } = await fetchJson(configUrl(themeName));
    if (response.status === 404) return { config: null, warnings: [] };
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return parseThemeConfig(raw, await texts);
  } catch (error) {
    const reason = error instanceof SyntaxError ? 'theme-setting.json 不是合法 JSON' : '读取主题配置失败';
    return { config: null, warnings: [reason + '：' + String(error)] };
  }
}
