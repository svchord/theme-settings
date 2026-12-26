import type {
  ApplyRule,
  ConditionMap,
  ConfigGroup,
  ConfigItem,
  ConfigTab,
  FeatureEntry,
  I18nText,
  LoadResult,
  SettingValue,
  TextTable,
} from './types';
import { allItems } from './items';
import { parseText } from './text';
import { ID_PATTERN, isHexColor, isRecord } from './util';
import { ENV_ALLOWED_VALUES, ENV_PREFIX } from '../env';
import { baseConfig, baseItemIds, BASE_TAB_ID } from './base-config';

const ICON_PATTERN = /^[A-Za-z][A-Za-z0-9_-]*$/;

function parseApply(raw: unknown): ApplyRule | null {
  if (!isRecord(raw)) return null;
  const kind = raw['kind'];
  if (kind === 'palette') {
    const generator = raw['generator'];
    if (typeof generator !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(generator)) return null;
    const schemeFrom = raw['schemeFrom'];
    if (schemeFrom !== undefined && (typeof schemeFrom !== 'string' || !ID_PATTERN.test(schemeFrom))) return null;
    const schemePlacement = raw['schemePlacement'];
    if (schemePlacement !== undefined && schemePlacement !== 'row' && schemePlacement !== 'picker') return null;
    if (schemePlacement === 'picker' && !schemeFrom) return null;
    const tonesRaw = raw['tones'];
    let tones: number[] | undefined;
    if (tonesRaw !== undefined) {
      if (
        !Array.isArray(tonesRaw) ||
        !tonesRaw.length ||
        !tonesRaw.every(
          (tone): tone is number => typeof tone === 'number' && Number.isInteger(tone) && tone >= 0 && tone <= 100
        )
      )
        return null;
      tones = tonesRaw;
    }
    return {
      kind,
      generator,
      ...(schemeFrom ? { schemeFrom } : {}),
      ...(schemePlacement ? { schemePlacement } : {}),
      ...(tones ? { tones } : {}),
    };
  }
  if (kind !== 'attribute' && kind !== 'class' && kind !== 'variable') return null;
  const name = raw['name'];
  if (typeof name !== 'string' || name !== name.trim()) return null;
  if (kind === 'class' && !/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name)) return null;
  if (kind === 'variable' && !/^--[A-Za-z0-9_-]+$/.test(name)) return null;
  if (kind === 'attribute' && !/^[A-Za-z][A-Za-z0-9:_-]*$/.test(name)) return null;
  const on = typeof raw['on'] === 'string' ? raw['on'] : undefined;
  const off = typeof raw['off'] === 'string' ? raw['off'] : undefined;
  return {
    kind,
    name: kind === 'attribute' ? name.toLowerCase() : name,
    ...(on === undefined ? {} : { on }),
    ...(off === undefined ? {} : { off }),
  };
}

function parseShowWhen(raw: unknown): ConditionMap | undefined {
  if (!isRecord(raw)) return undefined;
  const result: ConditionMap = Object.create(null);
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'boolean' || typeof value === 'string') {
      result[key] = value;
    } else if (Array.isArray(value)) {
      if (!value.length || !value.every((entry) => typeof entry === 'string' || typeof entry === 'boolean'))
        return undefined;
      result[key] = value;
    } else return undefined;
  }
  return Object.keys(result).length ? result : undefined;
}

function parseOptionalWhen(raw: unknown, label: string, field: string, warnings: string[]): ConditionMap | undefined {
  if (raw === undefined) return undefined;
  const when = parseShowWhen(raw);
  if (!when) warnings.push(`${label} 的 ${field} 条件无效，已忽略该条件`);
  return when;
}

function parseDisabledWhen(raw: unknown, label: string, warnings: string[]): ConfigItem['disabledWhen'] {
  if (raw === undefined) return undefined;
  const rules = Array.isArray(raw) ? raw : [raw];
  const parsed: NonNullable<ConfigItem['disabledWhen']> = [];
  if (!rules.length) warnings.push(`${label} 的 disabledWhen 为空，已忽略`);
  for (const rule of rules) {
    const when = isRecord(rule) && parseShowWhen(rule['when']);
    const reason = isRecord(rule) && parseText(rule['reason']);
    if (!when || !reason) {
      warnings.push(`${label} 的 disabledWhen 缺少合法的 when 或 reason，已忽略该规则`);
      continue;
    }
    parsed.push({ when, reason });
  }
  return parsed.length ? parsed : undefined;
}

function parseForce(raw: unknown): { value: SettingValue; when: ConditionMap } | undefined {
  if (!isRecord(raw)) return undefined;
  const when = parseShowWhen(raw['when']);
  const value = raw['value'];
  if (!when || (typeof value !== 'string' && typeof value !== 'boolean')) return undefined;
  return { value, when };
}

function parseItem(
  raw: unknown,
  index: number,
  warnings: string[],
  forceWhens: Array<[string, ConditionMap]>
): ConfigItem | null {
  if (!isRecord(raw)) {
    warnings.push(`第 ${index + 1} 项不是对象，已跳过`);
    return null;
  }
  const id = raw['id'];
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    warnings.push(`第 ${index + 1} 项的 id 非法（只允许字母、数字、- 和 _），已跳过`);
    return null;
  }
  const label = `"${id}"`;
  const type = raw['type'];
  if (type !== 'switch' && type !== 'select' && type !== 'color') {
    warnings.push(`${label} 的 type 必须是 switch、select 或 color，已跳过`);
    return null;
  }
  const title = parseText(raw['title']);
  if (!title) {
    warnings.push(`${label} 缺少 title，已跳过`);
    return null;
  }

  const apply = raw['apply'] === undefined ? undefined : (parseApply(raw['apply']) ?? null);
  if (apply === null) {
    warnings.push(`${label} 的 apply 非法（需要合法的 kind 与 name/generator），已跳过`);
    return null;
  }
  if (apply?.kind === 'class' && type !== 'switch') {
    warnings.push(`${label} 的 class 目标只支持 switch，已跳过`);
    return null;
  }
  if (type === 'switch' && apply?.kind === 'variable' && (apply.on === undefined || apply.off === undefined)) {
    warnings.push(`${label} 用 variable 时必须同时给 on 与 off 两个值，已跳过`);
    return null;
  }

  const description = parseText(raw['description']) ?? undefined;
  const showWhen = parseOptionalWhen(raw['showWhen'], label, 'showWhen', warnings);
  const disabledWhen = parseDisabledWhen(raw['disabledWhen'], label, warnings);
  const parsedForce = parseForce(raw['force']);
  if (parsedForce) forceWhens.push([label + ' 的 force', parsedForce.when]);
  if (raw['force'] !== undefined && !parsedForce) warnings.push(`${label} 的 force 无效，已忽略 force`);

  const baseFields = {
    id,
    title,
    ...(description ? { description } : {}),
    ...(showWhen ? { showWhen } : {}),
    ...(disabledWhen ? { disabledWhen } : {}),
  };

  if (type === 'color') {
    if (apply?.kind !== 'variable' && apply?.kind !== 'palette') {
      warnings.push(label + ' 的 color 类型必须声明 palette 或 variable apply，已跳过');
      return null;
    }
    const fallback = raw['default'];
    const isVariableColor = apply?.kind === 'variable';
    const isThemeDefault = isVariableColor && fallback === 'theme';
    if (typeof fallback !== 'string' || (!isHexColor(fallback) && !isThemeDefault)) {
      warnings.push(
        `${label} 的 default 必须是 #rrggbb 形式${isVariableColor ? "或 'theme'（跟随主色）" : ''}，已跳过`
      );
      return null;
    }
    const force =
      parsedForce && typeof parsedForce.value === 'string' && isHexColor(parsedForce.value)
        ? { when: parsedForce.when, value: parsedForce.value.toLowerCase() }
        : undefined;
    if (parsedForce && !force) warnings.push(`${label} 的 force.value 不是合法颜色值，已忽略 force`);
    return { ...baseFields, type, default: fallback.toLowerCase(), ...(force ? { force } : {}), apply };
  }

  if (apply?.kind === 'palette') {
    warnings.push(label + ' 的 palette 目标只支持 color，已跳过');
    return null;
  }
  const fields = { ...baseFields, ...(apply ? { apply } : {}) };
  if (type === 'switch') {
    const fallback = raw['default'];
    const isClass = apply?.kind === 'class';
    const defaultValue = isClass ? false : typeof fallback === 'boolean' ? fallback : true;
    if (isClass && fallback !== false) warnings.push(label + ' 的 class 开关默认值必须是 false，按 false 处理');
    else if (typeof fallback !== 'boolean') warnings.push(label + ' 的 default 不是布尔值，按 true 处理');
    const force = typeof parsedForce?.value === 'boolean' ? parsedForce : undefined;
    if (parsedForce && !force) warnings.push(`${label} 的 force.value 必须是布尔值，已忽略 force`);
    return { ...fields, type, default: defaultValue, ...(force ? { force } : {}) };
  }

  const optionsRaw = raw['options'];
  if (!Array.isArray(optionsRaw) || optionsRaw.length === 0) {
    warnings.push(`${label} 缺少 options，已跳过`);
    return null;
  }
  const options: Array<{ value: string; label: I18nText; group?: I18nText }> = [];
  for (const entry of optionsRaw) {
    if (!isRecord(entry) || typeof entry['value'] !== 'string' || !entry['value']) continue;
    const group = parseText(entry['group']) ?? undefined;
    options.push({
      value: entry['value'],
      label: parseText(entry['label']) ?? entry['value'],
      ...(group ? { group } : {}),
    });
  }
  if (!options.length) {
    warnings.push(`${label} 的 options 里没有合法项，已跳过`);
    return null;
  }
  const defaultValue = raw['default'];
  const fallbackValue = typeof defaultValue === 'string' ? defaultValue : options[0].value;
  if (typeof defaultValue !== 'string') warnings.push(`${label} 的 default 不是字符串，取第一个选项`);
  const validDefault = options.some((option) => option.value === fallbackValue);
  if (!validDefault) {
    warnings.push(`${label} 的 default "${fallbackValue}" 不在 options 里，取第一个选项`);
  }
  const value = validDefault ? fallbackValue : options[0].value;
  const force = parsedForce && options.some((option) => option.value === parsedForce.value) ? parsedForce : undefined;
  if (parsedForce && !force) warnings.push(`${label} 的 force.value 不在 options 里，已忽略 force`);
  return { ...fields, type, default: value, options, ...(force ? { force } : {}) };
}

function parseFeatures(raw: unknown, warnings: string[]): FeatureEntry[] | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw)) {
    warnings.push('features 必须是数组，已忽略');
    return undefined;
  }

  const entries: FeatureEntry[] = [];
  const seen = new Set<string>();
  for (const [index, value] of raw.entries()) {
    if (!isRecord(value)) {
      warnings.push(`第 ${index + 1} 个 feature 不是对象，已跳过`);
      continue;
    }
    const id = value['id'];
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
      warnings.push(`第 ${index + 1} 个 feature 的 id 非法，已跳过`);
      continue;
    }
    if (seen.has(id)) {
      warnings.push(`feature "${id}" 重复，后一个已跳过`);
      continue;
    }
    const rawWhen = value['when'];
    const when = rawWhen === null ? undefined : parseShowWhen(rawWhen);
    if (rawWhen !== undefined && rawWhen !== null && !when) {
      warnings.push(`功能 "${id}" 的 when 不是对象、空对象或没有有效条件（清空内置条件请用 null），已跳过此功能`);
      continue;
    }
    seen.add(id);
    const options = isRecord(value['options']) ? value['options'] : undefined;
    if (value['options'] !== undefined && !options) warnings.push(`功能 "${id}" 的 options 不是对象，已忽略`);
    entries.push({
      id,
      ...(rawWhen === null ? { when: null } : when ? { when } : {}),
      ...(options ? { options } : {}),
    });
  }
  return entries.length ? entries : undefined;
}

// 环中 force 会让生效值取决于求值入口。先找齐所有成环的边，再同时去掉这些强制规则。
function checkCycles(items: ConfigItem[], byId: Map<string, ConfigItem>, warnings: string[]) {
  const reaches = (when: ConditionMap, target: string) => {
    const queue = new Set(Object.keys(when));
    for (const id of queue) {
      if (id === target) return true;
      const dep = byId.get(id);
      if (!dep) continue;
      for (const key of Object.keys(dep.showWhen ?? {})) queue.add(key);
      for (const key of Object.keys(dep.force?.when ?? {})) queue.add(key);
    }
    return false;
  };
  const cyclicForces: ConfigItem[] = [];
  for (const item of items) {
    if (item.force && reaches(item.force.when, item.id)) {
      cyclicForces.push(item);
      warnings.push(item.id + ' 的 force 存在循环依赖，已忽略 force');
    }
    if (!item.showWhen) continue;
    if (reaches(item.showWhen, item.id)) warnings.push(item.id + ' 的 showWhen 存在循环依赖');
    const rule = item.apply;
    if (
      rule?.kind === 'palette' &&
      rule.schemePlacement === 'picker' &&
      rule.schemeFrom &&
      reaches(item.showWhen, rule.schemeFrom)
    ) {
      warnings.push(item.id + ' 的显隐依赖内嵌风格 ' + rule.schemeFrom + '，已恢复独立设置行');
      delete rule.schemePlacement;
    }
  }
  for (const item of cyclicForces) delete item.force;
}

export function parseThemeConfig(raw: unknown, texts: TextTable = {}): LoadResult {
  const warnings: string[] = [];
  if (!isRecord(raw)) return { config: null, warnings: ['theme-setting.json 的根节点不是对象'] };

  const features = parseFeatures(raw['features'], warnings);
  const reservedIds = baseItemIds();
  const seenItems = new Set<string>();
  const seenTabs = new Set<string>();
  const forceWhens: Array<[string, ConditionMap]> = [];

  const parseItems = (rawItems: unknown): ConfigItem[] => {
    if (!Array.isArray(rawItems)) return [];
    const parsed: ConfigItem[] = [];
    for (const [index, rawItem] of rawItems.entries()) {
      const item = parseItem(rawItem, index, warnings, forceWhens);
      if (!item) continue;
      if (reservedIds.has(item.id)) {
        warnings.push(`id "${item.id}" 是内置保留配置项，主题不能占用，已跳过`);
        continue;
      }
      if (seenItems.has(item.id)) {
        warnings.push(`id "${item.id}" 重复，后一个已跳过`);
        continue;
      }
      seenItems.add(item.id);
      parsed.push(item);
    }
    return parsed;
  };

  const parseGroups = (rawTab: Record<string, unknown>, label: string): ConfigGroup[] => {
    const rawGroups = rawTab['groups'];
    const groups: ConfigGroup[] = [];
    if (!Array.isArray(rawGroups)) {
      warnings.push(`${label} 缺少 groups 数组`);
      return groups;
    }
    for (const rawGroup of rawGroups) {
      if (!isRecord(rawGroup)) continue;
      const groupTitle = parseText(rawGroup['title']);
      const rawGroupId = rawGroup['id'];
      const groupId = typeof rawGroupId === 'string' && ID_PATTERN.test(rawGroupId) ? rawGroupId : undefined;
      if (rawGroupId !== undefined && !groupId) warnings.push(`${label} 的分组 id 非法，已忽略该 id`);
      const items = parseItems(rawGroup['items']);
      if (!items.length) continue;
      groups.push({
        ...(groupId ? { id: groupId } : {}),
        ...(groupTitle ? { title: groupTitle } : {}),
        items,
      });
    }
    return groups;
  };

  const rawTabs = raw['tabs'];
  const tabs: ConfigTab[] = [];
  if (Array.isArray(rawTabs)) {
    for (const [index, rawTab] of rawTabs.entries()) {
      if (!isRecord(rawTab)) continue;
      const id = rawTab['id'];
      if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
        warnings.push(`第 ${index + 1} 个页签的 id 非法，已跳过`);
        continue;
      }
      if (id === BASE_TAB_ID) {
        warnings.push(`页签 id "${BASE_TAB_ID}" 为内置保留页签，主题不能替换，已跳过`);
        continue;
      }
      if (seenTabs.has(id)) {
        warnings.push(`页签 id "${id}" 重复，后一个已跳过`);
        continue;
      }
      const tabTitle = parseText(rawTab['title']);
      if (!tabTitle) {
        warnings.push(`页签 "${id}" 缺少 title，已跳过`);
        continue;
      }
      const rawIcon = rawTab['icon'];
      const icon = typeof rawIcon === 'string' && ICON_PATTERN.test(rawIcon) ? rawIcon : undefined;
      if (rawIcon !== undefined && !icon) warnings.push(`页签 "${id}" 的 icon 非法，已忽略`);
      const groups = parseGroups(rawTab, `页签 "${id}"`);
      if (!groups.length) continue;
      seenTabs.add(id);
      tabs.push({ id, title: tabTitle, ...(icon ? { icon } : {}), groups });
    }
  } else {
    warnings.push('缺少 tabs 数组');
  }

  if (!tabs.length) return { config: null, warnings: [...warnings, '没有任何可用的配置项'] };

  const items = allItems({ tabs, texts });
  const byId = new Map([...allItems(baseConfig), ...items].map((item) => [item.id, item]));
  const owners = new Map<string, ConfigItem[]>();
  const attributes = new Map<string, string>();
  for (const item of byId.values()) {
    if (item.apply?.kind !== 'attribute') continue;
    const { name } = item.apply;
    const previous = attributes.get(name);
    if (previous) warnings.push(`设置项 "${previous}" 和 "${item.id}" 重复声明属性 "${name}"，同时写入时以后一项为准`);
    attributes.set(name, item.id);
  }
  const checkWhen = (label: string, when?: ConditionMap) => {
    if (!when) return;
    for (const [key, expected] of Object.entries(when)) {
      const allowed = Array.isArray(expected) ? expected : [expected];
      if (key.startsWith(ENV_PREFIX)) {
        const envAllowed = ENV_ALLOWED_VALUES[key];
        if (!envAllowed) {
          warnings.push(`${label}：引用了未知环境值 "${key}"`);
        } else if (allowed.some((value) => !envAllowed.includes(value))) {
          warnings.push(`${label}："${key}" 条件值无效（允许：${envAllowed.join(' / ')}）`);
        }
      } else if (!byId.has(key)) {
        warnings.push(`${label}：条件依赖 "${key}" 不存在`);
      }
    }
  };

  for (const [label, when] of forceWhens) checkWhen(label, when);
  for (const item of items) {
    checkWhen(`"${item.id}" 的 showWhen`, item.showWhen);
    for (const rule of item.disabledWhen ?? []) checkWhen(`"${item.id}" 的 disabledWhen`, rule.when);
    if (item.apply?.kind === 'palette' && item.apply.schemeFrom) {
      const targetId = item.apply.schemeFrom;
      const target = byId.get(targetId);
      if (!target) warnings.push(`"${item.id}" 的 schemeFrom 引用的设置项 "${targetId}" 不存在`);
      else if (target.type !== 'select')
        warnings.push(`"${item.id}" 的 schemeFrom 引用的 "${targetId}" 不是下拉选项（配色风格）`);
      if (item.apply.schemePlacement === 'picker') {
        if (target?.type !== 'select' || reservedIds.has(targetId)) {
          if (target?.type === 'select') warnings.push(item.id + ' 不能内嵌内置项 ' + targetId);
          delete item.apply.schemePlacement;
        } else {
          const group = owners.get(targetId) ?? [];
          group.push(item);
          owners.set(targetId, group);
        }
      }
    }
  }
  for (const [id, seeds] of owners) {
    if (seeds.length < 2) continue;
    warnings.push(id + ' 被多个种子内嵌，已恢复独立设置行');
    for (const seed of seeds) if (seed.apply?.kind === 'palette') delete seed.apply.schemePlacement;
  }
  checkCycles(items, byId, warnings);
  for (const entry of features ?? []) checkWhen(`功能 "${entry.id}" 的 when`, entry.when ?? undefined);

  return { config: { ...(features ? { features } : {}), tabs, texts }, warnings };
}
