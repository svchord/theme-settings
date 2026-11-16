import type { ConfigItem, SettingValue, SettingValues, ThemeConfig } from '../config/types';
import { allItems } from '../config/parse';
import { isHexColor } from '../config/util';

export function resolveValue(item: ConfigItem, values: SettingValues): SettingValue {
  const value = values[item.id];
  if (item.type === 'switch') return typeof value === 'boolean' ? value : item.default;
  if (typeof value !== 'string') return item.default;
  if (item.type === 'color') return isHexColor(value) ? value : item.default;
  return item.options?.some((option) => option.value === value) ? value : item.default;
}

export function findItem(config: ThemeConfig, id: string): ConfigItem | undefined {
  return allItems(config).find((item) => item.id === id);
}

/** 依赖判定：所有 showWhen 键都命中才算可见；数组表示命中其一。 */
export function isVisible(
  item: ConfigItem,
  config: ThemeConfig,
  values: SettingValues,
  stack: ReadonlySet<string> = new Set<string>()
): boolean {
  if (!item.showWhen) return true;
  if (stack.has(item.id)) return false;
  const nextStack = new Set(stack);
  nextStack.add(item.id);

  for (const [depId, expected] of Object.entries(item.showWhen)) {
    const dependency = findItem(config, depId);
    if (!dependency || !isVisible(dependency, config, values, nextStack)) return false;
    const actual = resolveValue(dependency, values);
    const allowed = Array.isArray(expected) ? expected : [expected];
    if (!allowed.includes(actual)) return false;
  }
  return true;
}
