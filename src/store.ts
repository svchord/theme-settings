import type { Plugin } from 'siyuan';
import { findItem, resolveValue } from './apply/values';
import { allItems } from './config/parse';
import type { SettingValues, ThemeConfig } from './config/types';

export const STORAGE_NAME = 'theme-settings';
export const BASE_NAMESPACE = '__base__';
export type Store = Record<string, SettingValues>;

export function normalizeStore(raw: unknown): Store {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).filter(([, values]) => values && typeof values === 'object' && !Array.isArray(values))
  );
}

// 在内存中迁移旧版自动配色，随下次编辑一起保存，避免重置种子后又切回内置预设。
export function migrateColorScheme(store: Store, theme: string | null, config: ThemeConfig | null): Store {
  if (!theme || !config || !store[theme]) return store;
  const local = store[theme];
  for (const seed of allItems(config)) {
    const rule = seed.apply;
    if (rule?.kind !== 'palette' || rule.generator !== 'm3' || !rule.schemeFrom) continue;
    const id = rule.schemeFrom;
    if (local[id] !== undefined && local[id] !== 'auto') continue;
    const style = findItem(config, id);
    if (style?.default !== 'gm3' || !style.options?.some((option) => option.value === 'tonal-spot')) continue;
    const builtin = String(resolveValue(seed, local)).toLowerCase() === String(seed.default).toLowerCase();
    if (builtin && local[id] === undefined) continue;
    return { ...store, [theme]: { ...local, [id]: builtin ? 'gm3' : 'tonal-spot' } };
  }
  return store;
}

/** 只读本次配置认识的键。配置文件缺失、损坏或临时降级都不能作为清理历史设置的依据。 */
export function themeValues(
  store: Store,
  theme: string | null,
  config: ThemeConfig | null,
  baseIds: ReadonlySet<string> = new Set()
): SettingValues {
  const values: SettingValues = {};
  if (!config) return values;
  const shared = store[BASE_NAMESPACE] ?? {};
  const local = (theme && store[theme]) || {};
  for (const item of allItems(config)) {
    values[item.id] = resolveValue(item, baseIds.has(item.id) ? shared : local);
  }
  return values;
}

export function defaultValues(config: ThemeConfig): SettingValues {
  return themeValues({}, null, config);
}

// 宿主请求在某些内核错误下不会兑现也不会拒绝，不能让后续读写一直卡在队列里。
async function withTimeout<T>(task: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('存储请求超时')), 10000);
  });
  try {
    return await Promise.race([task, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export async function loadStore(plugin: Plugin): Promise<Store> {
  const raw = await withTimeout(plugin.loadData(STORAGE_NAME));
  if (raw && (typeof raw !== 'object' || Array.isArray(raw))) throw new Error('设置文件格式无效');
  return normalizeStore(raw);
}

export async function saveStore(plugin: Plugin, store: Store): Promise<void> {
  const result = await withTimeout(plugin.saveData(STORAGE_NAME, store));
  if (result?.code) throw new Error(result.msg || '保存失败，错误码 ' + result.code);
}
