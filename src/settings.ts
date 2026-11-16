import type { Plugin } from 'siyuan';
import { allItems, isHexColor } from './theme-config';
import type { SettingValues, ThemeConfig } from './theme-config';

export const STORAGE_NAME = 'theme-settings';

/** 直接用主题名做键：换主题不应带走上一套主题的开关值。 */
export type Store = Record<string, SettingValues>;

export function emptyStore(): Store {
  return {};
}

export function defaultValues(config: ThemeConfig | null): SettingValues {
  const values: SettingValues = {};
  if (!config) return values;
  for (const item of allItems(config)) values[item.id] = item.default;
  return values;
}

/** 丢弃配置里没有的 id 与非法取值，避免把主题不认识的属性写进 DOM。 */
export function normalizeValues(config: ThemeConfig | null, raw: unknown): SettingValues {
  const values = defaultValues(config);
  if (!config || !raw || typeof raw !== 'object') return values;

  const record = raw as Record<string, unknown>;
  for (const item of allItems(config)) {
    const value = record[item.id];
    if (item.type === 'switch' && typeof value === 'boolean') values[item.id] = value;
    else if (
      item.type === 'select' &&
      typeof value === 'string' &&
      item.options?.some((option) => option.value === value)
    ) {
      values[item.id] = value;
    } else if (item.type === 'color' && typeof value === 'string' && isHexColor(value)) {
      values[item.id] = value;
    }
  }
  return values;
}

export function normalizeStore(raw: unknown): Store {
  const store: Store = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return store;
  for (const [theme, values] of Object.entries(raw as Record<string, unknown>)) {
    if (values && typeof values === 'object' && !Array.isArray(values)) {
      store[theme] = values as SettingValues;
    }
  }
  return store;
}

export function themeValues(store: Store, theme: string | null, config: ThemeConfig | null): SettingValues {
  if (!theme) return defaultValues(config);
  return normalizeValues(config, store[theme]);
}

/** 清掉主题改版后已删除的键；返回是否真的删了，调用方据此决定要不要落盘。 */
export function pruneTheme(store: Store, theme: string, config: ThemeConfig): boolean {
  const raw = store[theme];
  if (!raw) return false;
  const allowed = new Set<string>();
  for (const item of allItems(config)) allowed.add(item.id);

  const next: SettingValues = {};
  for (const [key, value] of Object.entries(raw)) {
    if (allowed.has(key)) next[key] = value;
  }
  if (Object.keys(next).length === Object.keys(raw).length) return false;
  store[theme] = next;
  return true;
}

export async function loadStore(plugin: Plugin): Promise<Store> {
  const raw = await plugin.loadData(STORAGE_NAME).catch(() => null);
  return normalizeStore(raw);
}

export async function saveStore(plugin: Plugin, store: Store): Promise<void> {
  // 只读/发布会话写不进去；内存里的值已经生效，不需要打扰用户。
  await plugin.saveData(STORAGE_NAME, store).catch(() => undefined);
}
