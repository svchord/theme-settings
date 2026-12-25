import type { ConditionMap, ConfigItem, SettingValue, SettingValues, ThemeConfig } from '../config/types';
import { allItems } from '../config/parse';
import { ENV_PREFIX } from '../env';
import { isHexColor } from '../config/util';

export function resolveValue(item: ConfigItem, values: SettingValues): SettingValue {
  const value = values[item.id];
  if (item.type === 'switch') return typeof value === 'boolean' ? value : item.default;
  if (typeof value !== 'string') return item.default;
  if (item.type === 'color') {
    if (item.default === 'theme' && value === 'theme') return value;
    return isHexColor(value) ? value : item.default;
  }
  return item.options?.some((option) => option.value === value) ? value : item.default;
}

const itemsByConfig = new WeakMap<ThemeConfig, Map<string, ConfigItem>>();

export function findItem(config: ThemeConfig, id: string): ConfigItem | undefined {
  let index = itemsByConfig.get(config);
  if (!index) {
    index = new Map(allItems(config).map((item) => [item.id, item]));
    itemsByConfig.set(config, index);
  }
  return index.get(id);
}

/**
 * 条件表是否全部命中。env.* 直接读环境值，其余按依赖项的**生效值**解析。
 *
 * 必须用 effectiveValue 而不是存储值：force 把某个选项钉住时（顶栏融合关闭时
 * tabStyle 钉成 classic），下游的 showWhen / feature 挂载条件要跟着钉住后的值走，
 * 否则属性写的是 classic、feature 却还按 chrome 挂着，两边对不上。
 */
export function matchesWhen(
  when: ConditionMap,
  config: ThemeConfig,
  values: SettingValues,
  env: SettingValues,
  stack: ReadonlySet<string> = new Set()
): boolean {
  for (const [depId, expected] of Object.entries(when)) {
    const allowed = Array.isArray(expected) ? expected : [expected];
    if (depId.startsWith(ENV_PREFIX)) {
      if (!allowed.includes(env[depId])) return false;
      continue;
    }
    const dependency = findItem(config, depId);
    if (!dependency || !isVisible(dependency, config, values, env, stack)) return false;
    if (!allowed.includes(effectiveValueIn(dependency, config, values, env, stack))) return false;
  }
  return true;
}

/** 带环检测的 force 求值：A 的 force 依赖 B、B 又依赖 A 时放弃强制，退回存储值。 */
function forcedValueIn(
  item: ConfigItem,
  config: ThemeConfig,
  values: SettingValues,
  env: SettingValues,
  stack: ReadonlySet<string>
): SettingValue | undefined {
  if (!item.force || stack.has(item.id)) return undefined;
  const nextStack = new Set(stack);
  nextStack.add(item.id);
  return matchesWhen(item.force.when, config, values, env, nextStack) ? item.force.value : undefined;
}

function effectiveValueIn(
  item: ConfigItem,
  config: ThemeConfig,
  values: SettingValues,
  env: SettingValues,
  stack: ReadonlySet<string>
): SettingValue {
  const forced = forcedValueIn(item, config, values, env, stack);
  return forced === undefined ? resolveValue(item, values) : resolveValue(item, { [item.id]: forced });
}

/**
 * 依赖判定：disabledWhen 命中时控件禁用但仍显示。
 *
 * 和 isVisible 的分工见 ConfigItem.disabledWhen。依赖项自己不可见时，被依赖项的
 * 禁用状态也就不重要了——调用方只在可见行上渲染禁用。
 */
export function disabledReason(item: ConfigItem, config: ThemeConfig, values: SettingValues, env: SettingValues = {}) {
  if (!item.disabledWhen) return undefined;
  const stack = new Set([item.id]);
  return item.disabledWhen.find(({ when }) => matchesWhen(when, config, values, env, stack))?.reason;
}

export function isDisabled(
  item: ConfigItem,
  config: ThemeConfig,
  values: SettingValues,
  env: SettingValues = {}
): boolean {
  return disabledReason(item, config, values, env) !== undefined;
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
  return forcedValueIn(item, config, values, env, new Set<string>());
}

/** 实际生效的值：force 命中就用强制值，否则用户值/默认值。 */
export function effectiveValue(
  item: ConfigItem,
  config: ThemeConfig,
  values: SettingValues,
  env: SettingValues = {}
): SettingValue {
  return effectiveValueIn(item, config, values, env, new Set<string>());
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
