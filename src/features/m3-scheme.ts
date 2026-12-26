import { findItem, itemIndex } from '../config/items';
import { resolveValue } from '../apply/values';
import type { SettingValues, ThemeConfig } from '../config/types';
import type { Store } from '../store';

const LEGACY_VARIANTS = new Map([
  ['auto', 'tonal-spot'],
  ['fidelity', 'expressive'],
  ['monochrome', 'neutral'],
]);

export function normalizeVariant(variant = 'tonal-spot'): string {
  return LEGACY_VARIANTS.get(variant) ?? variant;
}

// 在内存中迁移旧版自动配色与已移除的 2021 变体，随下次编辑一起保存，避免重置种子后又切回旧值。
export function migrateColorScheme(store: Store, theme: string | null, config: ThemeConfig | null): Store {
  if (!theme || !config || !store[theme]) return store;
  const original = store[theme];
  let local: SettingValues | undefined;
  const write = (id: string, value: string) => {
    local ??= { ...original };
    local[id] = value;
  };
  for (const seed of itemIndex(config).items) {
    const rule = seed.apply;
    if (rule?.kind !== 'palette' || rule.generator !== 'm3' || !rule.schemeFrom) continue;
    const id = rule.schemeFrom;
    const style = findItem(config, id);
    if (style?.type !== 'select') continue;
    const current = local ? local[id] : original[id];
    const mapped = typeof current === 'string' && current !== 'auto' ? normalizeVariant(current) : undefined;
    if (mapped && mapped !== current && style.options.some((option) => option.value === mapped)) {
      write(id, mapped);
      continue;
    }
    if (current !== undefined && current !== 'auto') continue;
    if (style.default !== 'gm3' || !style.options.some((option) => option.value === 'tonal-spot')) continue;
    const builtin = String(resolveValue(seed, local ?? original)).toLowerCase() === String(seed.default).toLowerCase();
    if (builtin && current === undefined) continue;
    write(id, builtin ? 'gm3' : 'tonal-spot');
  }
  return local ? { ...store, [theme]: local } : store;
}
