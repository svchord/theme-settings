import type { ConfigItem, SettingValue, SettingValues, ThemeConfig } from '../config/types';
import { allItems } from '../config/parse';
import { ENV_PREFIX } from '../env';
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

/** 条件表是否全部命中。env.* 直接读环境值，其余按配置项解析。 */
function matchesWhen(
  when: Record<string, SettingValue | SettingValue[]>,
  config: ThemeConfig,
  values: SettingValues,
  env: SettingValues,
  stack: ReadonlySet<string>
): boolean {
  for (const [depId, expected] of Object.entries(when)) {
    const allowed = Array.isArray(expected) ? expected : [expected];
    if (depId.startsWith(ENV_PREFIX)) {
      if (!allowed.includes(env[depId])) return false;
      continue;
    }
    const dependency = findItem(config, depId);
    if (!dependency || !isVisible(dependency, config, values, env, stack)) return false;
    if (!allowed.includes(resolveValue(dependency, values))) return false;
  }
  return true;
}

/**
 * 依赖判定：disabledWhen 命中时控件禁用但仍显示。
 *
 * 和 isVisible 的分工见 ConfigItem.disabledWhen。依赖项自己不可见时，被依赖项的
 * 禁用状态也就不重要了——调用方只在可见行上渲染禁用。
 */
export function isDisabled(
  item: ConfigItem,
  config: ThemeConfig,
  values: SettingValues,
  env: SettingValues = {},
  stack: ReadonlySet<string> = new Set<string>()
): boolean {
  if (!item.disabledWhen) return false;
  if (stack.has(item.id)) return false;
  const nextStack = new Set(stack);
  nextStack.add(item.id);
  return matchesWhen(item.disabledWhen.when, config, values, env, nextStack);
}

/**
 * 条件成立时返回强制值，否则 undefined。
 *
 * 强制值只在求值时生效，**不写回存储**——条件消失后用户原来的选择自动回来。
 */
export function forcedValue(
  item: ConfigItem,
  config: ThemeConfig,
  values: SettingValues,
  env: SettingValues = {}
): SettingValue | undefined {
  if (!item.force) return undefined;
  return matchesWhen(item.force.when, config, values, env, new Set([item.id])) ? item.force.value : undefined;
}

/** 实际生效的值：force 命中就用强制值，否则用户值/默认值。 */
export function effectiveValue(
  item: ConfigItem,
  config: ThemeConfig,
  values: SettingValues,
  env: SettingValues = {}
): SettingValue {
  return forcedValue(item, config, values, env) ?? resolveValue(item, values);
}

/** 依赖判定：所有 showWhen 键都命中才算可见；数组表示命中其一。 */
export function isVisible(
  item: ConfigItem,
  config: ThemeConfig,
  values: SettingValues,
  env: SettingValues = {},
  stack: ReadonlySet<string> = new Set<string>()
): boolean {
  if (!item.showWhen) return true;
  if (stack.has(item.id)) return false;
  const nextStack = new Set(stack);
  nextStack.add(item.id);
  return matchesWhen(item.showWhen, config, values, env, nextStack);
}
