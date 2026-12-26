import type { ConfigItem, ForceRule, ThemeConfig } from './types';

export function allItems(config: ThemeConfig): ConfigItem[] {
  return config.tabs.flatMap((tab) => tab.groups.flatMap((group) => group.items));
}

// 一份配置对应多组设置行，按配置实例复用索引，切主题后随旧配置一起释放。
const indexes = new WeakMap<ThemeConfig, ReturnType<typeof buildIndex>>();

function buildIndex(config: ThemeConfig) {
  const items = allItems(config);
  const byId = new Map(items.map((item) => [item.id, item]));
  const embedded = new Set<string>();
  for (const { apply } of items) {
    if (apply?.kind !== 'palette' || !apply.schemeFrom) continue;
    if (byId.get(apply.schemeFrom)?.type === 'select') embedded.add(apply.schemeFrom);
  }
  return { items, byId, embedded };
}

export function itemIndex(config: ThemeConfig) {
  let index = indexes.get(config);
  if (!index) {
    index = buildIndex(config);
    indexes.set(config, index);
  }
  return index;
}

export function findItem(config: ThemeConfig, id: string) {
  return itemIndex(config).byId.get(id);
}

export function itemForceRules(item: ConfigItem): ForceRule[] {
  if (!item.force) return [];
  return Array.isArray(item.force) ? item.force : [item.force];
}
