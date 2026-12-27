import type { ConditionMap, ConfigItem, SettingValue, SettingValues, ThemeConfig } from '../config/types';
import { findItem, itemForceRules } from '../config/items';
import { ENV_PREFIX } from '../env';
import { isHexColor } from '../config/util';

export function resolveValue(item: ConfigItem, values: SettingValues): SettingValue {
  const value = values[item.id];
  if (item.type === 'switch') return typeof value === 'boolean' ? value : item.default;
  if (typeof value !== 'string') return item.default;
  if (item.type === 'color') {
    if (item.default === 'theme' && value === 'theme') return value;
    return isHexColor(value) ? value.toLowerCase() : item.default;
  }
  return item.options?.some((option) => option.value === value) ? value : item.default;
}

// 同一次求值里 showWhen 和 force 常引用相同的上游。只缓存这一轮的结果，避免跨编辑复用旧值。
export function matchesWhen(
  when: ConditionMap,
  config: ThemeConfig,
  values: SettingValues,
  env: SettingValues,
  owner?: string
): boolean {
  const seen = new Map<string, SettingValue | undefined>();
  if (owner) seen.set(owner, undefined);
  const read = (id: string): SettingValue | undefined => {
    if (id.startsWith(ENV_PREFIX)) return env[id];
    if (seen.has(id)) return seen.get(id);
    const item = findItem(config, id);
    if (!item) return;
    // 尚未完成的依赖再次出现时按不可见处理。
    seen.set(id, undefined);
    if (item.showWhen && !matches(item.showWhen)) return;
    let value: SettingValue | undefined;
    for (const rule of itemForceRules(item)) {
      if (matches(rule.when)) {
        value = rule.value;
        break;
      }
    }
    if (value === undefined) value = resolveValue(item, values);
    seen.set(id, value);
    return value;
  };
  function matches(conditions: ConditionMap): boolean {
    for (const [id, expected] of Object.entries(conditions)) {
      const value = read(id);
      if (value === undefined) return false;
      const color = typeof value === 'string' && isHexColor(value) && findItem(config, id)?.type === 'color';
      const matchesValue = (candidate: SettingValue) =>
        value === (color && typeof candidate === 'string' ? candidate.toLowerCase() : candidate);
      if (!(Array.isArray(expected) ? expected.some(matchesValue) : matchesValue(expected))) return false;
    }
    return true;
  }
  return matches(when);
}

export function disabledReason(item: ConfigItem, config: ThemeConfig, values: SettingValues, env: SettingValues = {}) {
  return item.disabledWhen?.find(({ when }) => matchesWhen(when, config, values, env))?.reason;
}

export function forcedValue(
  item: ConfigItem,
  config: ThemeConfig,
  values: SettingValues,
  env: SettingValues = {}
): SettingValue | undefined {
  for (const rule of itemForceRules(item)) {
    if (matchesWhen(rule.when, config, values, env, item.id)) return rule.value;
  }
  return undefined;
}

export function effectiveValue(
  item: ConfigItem,
  config: ThemeConfig,
  values: SettingValues,
  env: SettingValues = {}
): SettingValue {
  return forcedValue(item, config, values, env) ?? resolveValue(item, values);
}

export function isVisible(
  item: ConfigItem,
  config: ThemeConfig,
  values: SettingValues,
  env: SettingValues = {}
): boolean {
  return !item.showWhen || matchesWhen(item.showWhen, config, values, env, item.id);
}

/** 主题用带 `m3` 选项的 `style` select 声明当前设计语言；未声明时沿用默认 M3。 */
export function designLanguage(config: ThemeConfig, values: SettingValues, env: SettingValues = {}): string | null {
  const item = findItem(config, 'style');
  if (item?.type !== 'select' || !item.options.some((option) => option.value === 'm3')) return null;
  return String(effectiveValue(item, config, values, env));
}

export function isM3DesignLanguage(config: ThemeConfig, values: SettingValues, env: SettingValues = {}): boolean {
  return (designLanguage(config, values, env) ?? 'm3') === 'm3';
}
