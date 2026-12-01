import type { Plugin } from 'siyuan';
import { allItems } from './config/parse';
import { isHexColor } from './config/util';
import type { SettingValues, ThemeConfig } from './config/types';

export const STORAGE_NAME = 'theme-settings';

/** 内置配置（插件自带功能）的值不随主题走，用这个保留键存。 */
export const BASE_NAMESPACE = '__base__';

/** 直接用主题名做键：换主题不应带走上一套主题的开关值。 */
export type Store = Record<string, SettingValues>;

export function defaultValues(config: ThemeConfig | null): SettingValues {
  const values: SettingValues = {};
  if (!config) return values;
  for (const item of allItems(config)) values[item.id] = item.default;
  return values;
}

/**
 * 丢弃配置里没有的 id 与非法取值，避免把主题不认识的属性写进 DOM。
 * accept 用来限定只处理某个命名空间的项：内置桶和主题桶各自只认自己的 id，
 * 否则两边都会把全部默认值填上，合并时互相覆盖。
 */
export function normalizeValues(
  config: ThemeConfig | null,
  raw: unknown,
  accept: (id: string) => boolean = () => true
): SettingValues {
  const values: SettingValues = {};
  if (!config) return values;
  /* 只处理 accept 认可的项：从 defaultValues 整体起算会把别的命名空间的
   * 默认值也带出来，合并时互相覆盖。 */
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  for (const item of allItems(config)) {
    if (!accept(item.id)) continue;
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
    } else {
      values[item.id] = item.default;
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

/**
 * 主题值 + 内置值。内置配置项的值跨主题共享，单独一个命名空间。
 * 两个桶各自只认自己的配置项，互不覆盖。
 */
export function themeValues(
  store: Store,
  theme: string | null,
  config: ThemeConfig | null,
  baseIds: ReadonlySet<string> = new Set()
): SettingValues {
  const values = defaultValues(config);
  Object.assign(
    values,
    normalizeValues(config, store[BASE_NAMESPACE], (id) => baseIds.has(id))
  );
  if (theme)
    Object.assign(
      values,
      normalizeValues(config, store[theme], (id) => !baseIds.has(id))
    );
  return values;
}

/** 清掉主题改版后已删除的键；返回是否真的删了，调用方据此决定要不要落盘。 */
function pruneBucket(store: Store, bucket: string, allowed: Set<string>): boolean {
  const raw = store[bucket];
  if (!raw) return false;

  const next: SettingValues = {};
  for (const [key, value] of Object.entries(raw)) {
    if (allowed.has(key)) next[key] = value;
  }
  if (Object.keys(next).length === Object.keys(raw).length) return false;
  store[bucket] = next;
  return true;
}

export function pruneTheme(store: Store, theme: string, config: ThemeConfig): boolean {
  const allowed = new Set<string>();
  for (const item of allItems(config)) allowed.add(item.id);
  return pruneBucket(store, theme, allowed);
}

/** 内置配置项 id 变了（插件升级删掉某项）时清掉孤儿值。 */
export function pruneBase(store: Store, baseIds: Set<string>): boolean {
  return pruneBucket(store, BASE_NAMESPACE, baseIds);
}

export async function loadStore(plugin: Plugin): Promise<Store> {
  const raw = await plugin.loadData(STORAGE_NAME).catch(() => null);
  return normalizeStore(raw);
}

export async function saveStore(plugin: Plugin, store: Store): Promise<void> {
  await plugin.saveData(STORAGE_NAME, store).catch(() => undefined);
}
