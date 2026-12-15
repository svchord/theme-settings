import type { LoadResult, TextTable } from './types';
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

async function fetchJson(url: string): Promise<unknown | null> {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

export async function loadThemeConfig(themeName: string): Promise<LoadResult> {
  const textsPromise = fetchJson(textUrl(themeName));
  let response: Response;
  try {
    response = await fetch(configUrl(themeName), { cache: 'no-store' });
  } catch (error) {
    return { config: null, warnings: [`读取主题配置失败：${String(error)}`] };
  }
  if (response.status === 404) return { config: null, warnings: [] };
  if (!response.ok) return { config: null, warnings: ['读取主题配置失败，HTTP ' + response.status] };

  let raw: unknown;
  try {
    raw = await response.json();
  } catch (error) {
    return { config: null, warnings: [`theme-setting.json 不是合法 JSON：${String(error)}`] };
  }

  const texts: TextTable = parseTextTable(await textsPromise);
  return parseThemeConfig(raw, texts);
}
