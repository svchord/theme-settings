import type {
  ApplyRule,
  ConfigItem,
  ConfigGroup,
  ConfigTab,
  FeatureEntry,
  FeaturePlacement,
  I18nText,
  LoadResult,
  SettingValue,
  TextTable,
  ThemeConfig,
} from './types';
import { parseText } from './text';
import { ID_PATTERN, isHexColor, isRecord } from './util';
import { ENV_PREFIX } from '../env';

export function allItems(config: ThemeConfig): ConfigItem[] {
  return config.tabs.flatMap((tab) => tab.groups.flatMap((group) => group.items));
}

function parseApply(raw: unknown): ApplyRule | null {
  if (!isRecord(raw)) return null;
  const kind = raw['kind'];
  if (kind === 'palette') {
    const generator = raw['generator'];
    if (typeof generator !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(generator)) return null;
    const tonesRaw = raw['tones'];
    const tones = Array.isArray(tonesRaw)
      ? tonesRaw.filter((tone): tone is number => typeof tone === 'number' && tone >= 0 && tone <= 100)
      : undefined;
    return { kind, name: '', generator, ...(tones?.length ? { tones } : {}) };
  }
  if (kind !== 'attribute' && kind !== 'class' && kind !== 'variable') return null;
  const rawName = raw['name'];
  if (typeof rawName !== 'string' || !rawName.trim()) return null;
  const name = rawName.trim();
  if (kind === 'class' && !/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name)) return null;
  if (kind === 'variable' && !/^--[A-Za-z0-9_-]+$/.test(name)) return null;
  if (kind === 'attribute' && !/^[A-Za-z][A-Za-z0-9:_-]*$/.test(name)) return null;
  const on = typeof raw['on'] === 'string' ? raw['on'] : undefined;
  const off = typeof raw['off'] === 'string' ? raw['off'] : undefined;
  return {
    kind,
    name,
    ...(on === undefined ? {} : { on }),
    ...(off === undefined ? {} : { off }),
  };
}

function parseShowWhen(raw: unknown): Record<string, SettingValue | SettingValue[]> | undefined {
  if (!isRecord(raw)) return undefined;
  const result: Record<string, SettingValue | SettingValue[]> = {};
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'boolean' || typeof value === 'string') {
      result[key] = value;
    } else if (Array.isArray(value)) {
      const list = value.filter(
        (entry): entry is SettingValue => typeof entry === 'string' || typeof entry === 'boolean'
      );
      if (list.length) result[key] = list;
    }
  }
  return Object.keys(result).length ? result : undefined;
}

/** 解析 disabledWhen：条件命中时禁用控件、行保留。reason 缺失就整条丢弃——
 *  只禁不解释的控件比不禁用更难懂。 */
function parseDisabledWhen(raw: unknown, label: string, warnings: string[]): ConfigItem['disabledWhen'] {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    warnings.push(`${label} 的 disabledWhen 不是对象，已忽略`);
    return undefined;
  }
  const when = parseShowWhen(raw['when']);
  const reason = parseText(raw['reason']);
  if (!when || !reason) {
    warnings.push(`${label} 的 disabledWhen 缺少 when 或 reason，已忽略`);
    return undefined;
  }
  return { when, reason };
}

/** 解析 force：条件成立时强制生效的值，不写回存储。 */
function parseForce(raw: unknown): ConfigItem['force'] {
  if (!isRecord(raw)) return undefined;
  const when = parseShowWhen(raw['when']);
  const value = raw['value'];
  if (!when || (typeof value !== 'string' && typeof value !== 'boolean')) return undefined;
  return { value, when };
}

function parseItem(raw: unknown, index: number, warnings: string[]): ConfigItem | null {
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
  const apply = parseApply(raw['apply']);
  if (!apply) {
    warnings.push(`${label} 的 apply 非法（需要合法的 kind 与 name），已跳过`);
    return null;
  }
  if (apply.kind === 'class' && type !== 'switch') {
    warnings.push(`${label} 的 class 目标只支持 switch，已跳过`);
    return null;
  }
  if (apply.kind === 'palette' && type !== 'color') {
    warnings.push(`${label} 的 palette 目标只支持 color，已跳过`);
    return null;
  }
  if (type === 'color' && apply.kind !== 'palette') {
    warnings.push(`${label} 的 color 类型只支持 palette 目标，已跳过`);
    return null;
  }

  const description = parseText(raw['description']) ?? undefined;
  const showWhen = parseShowWhen(raw['showWhen']);
  const disabledWhen = parseDisabledWhen(raw['disabledWhen'], label, warnings);
  const force = parseForce(raw['force']);

  if (type === 'color') {
    const fallback = raw['default'];
    if (typeof fallback !== 'string' || !isHexColor(fallback)) {
      warnings.push(`${label} 的 default 必须是 #rrggbb 形式，已跳过`);
      return null;
    }
    return {
      id,
      type,
      title,
      ...(description ? { description } : {}),
      default: fallback,
      apply,
      ...(showWhen ? { showWhen } : {}),
      ...(disabledWhen ? { disabledWhen } : {}),
      ...(force ? { force } : {}),
    };
  }

  if (type === 'switch') {
    const fallback = raw['default'];
    const defaultValue = typeof fallback === 'boolean' ? (apply.kind === 'class' ? false : fallback) : true;
    if (typeof fallback !== 'boolean') warnings.push(`${label} 的 default 不是布尔值，按 true 处理`);
    if (apply.kind === 'variable' && (apply.on === undefined || apply.off === undefined)) {
      warnings.push(`${label} 用 variable 时必须同时给 on 与 off 两个值，已跳过`);
      return null;
    }
    return {
      id,
      type,
      title,
      ...(description ? { description } : {}),
      default: defaultValue,
      apply,
      ...(showWhen ? { showWhen } : {}),
      ...(disabledWhen ? { disabledWhen } : {}),
      ...(force ? { force } : {}),
    };
  }

  const optionsRaw = raw['options'];
  if (!Array.isArray(optionsRaw) || optionsRaw.length === 0) {
    warnings.push(`${label} 缺少 options，已跳过`);
    return null;
  }
  const options: Array<{ value: string; label: I18nText }> = [];
  for (const entry of optionsRaw) {
    if (!isRecord(entry) || typeof entry['value'] !== 'string') continue;
    options.push({ value: entry['value'], label: parseText(entry['label']) ?? entry['value'] });
  }
  if (!options.length) {
    warnings.push(`${label} 的 options 里没有合法项，已跳过`);
    return null;
  }
  const defaultValue = raw['default'];
  const fallbackValue = typeof defaultValue === 'string' ? defaultValue : options[0].value;
  if (typeof defaultValue !== 'string') warnings.push(`${label} 的 default 不是字符串，取第一个选项`);
  if (!options.some((option) => option.value === fallbackValue)) {
    warnings.push(`${label} 的 default "${fallbackValue}" 不在 options 里，取第一个选项`);
  }
  const value = options.some((option) => option.value === fallbackValue) ? fallbackValue : options[0].value;
  return {
    id,
    type,
    title,
    ...(description ? { description } : {}),
    default: value,
    options,
    apply,
    ...(showWhen ? { showWhen } : {}),
    ...(disabledWhen ? { disabledWhen } : {}),
    ...(force ? { force } : {}),
  };
}

function parsePlacement(raw: unknown, id: string, warnings: string[]): FeaturePlacement | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) {
    warnings.push(`功能 "${id}" 的 place 不是对象，已忽略`);
    return undefined;
  }
  const tab = raw['tab'];
  if (typeof tab !== 'string' || !tab) {
    /* 不能静默返回 undefined：上层会当成「没写 place」，警告文案就指错了。 */
    warnings.push(`功能 "${id}" 的 place.tab 缺失或非法，已忽略`);
    return undefined;
  }
  const group = raw['group'];
  return typeof group === 'string' && group ? { tab, group } : { tab };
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
    seen.add(id);

    const place = parsePlacement(value['place'], id, warnings);
    const when = isRecord(value['when']) ? (value['when'] as Record<string, SettingValue | SettingValue[]>) : undefined;
    if (value['when'] !== undefined && !when) warnings.push(`功能 "${id}" 的 when 不是对象，已忽略`);
    const options = isRecord(value['options']) ? value['options'] : undefined;
    if (value['options'] !== undefined && !options) warnings.push(`功能 "${id}" 的 options 不是对象，已忽略`);
    entries.push({
      id,
      ...(place ? { place } : {}),
      ...(when ? { when } : {}),
      ...(options ? { options } : {}),
    });
  }
  return entries.length ? entries : undefined;
}

export function parseThemeConfig(raw: unknown, texts: TextTable = {}): LoadResult {
  const warnings: string[] = [];
  if (!isRecord(raw)) return { config: null, warnings: ['theme-setting.json 的根节点不是对象'] };

  const title = parseText(raw['title']) ?? undefined;
  const features = parseFeatures(raw['features'], warnings);
  const seenItems = new Set<string>();
  const seenTabs = new Set<string>();

  const parseItems = (rawItems: unknown): ConfigItem[] => {
    if (!Array.isArray(rawItems)) return [];
    const parsed: ConfigItem[] = [];
    for (const [index, rawItem] of rawItems.entries()) {
      const item = parseItem(rawItem, index, warnings);
      if (!item) continue;
      if (seenItems.has(item.id)) {
        warnings.push(`id "${item.id}" 重复，后一个已跳过`);
        continue;
      }
      seenItems.add(item.id);
      parsed.push(item);
    }
    /* 空 items 不报警告：占位组（等着 feature 填充）本来就该是空的。 */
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
      const groupId =
        typeof rawGroup['id'] === 'string' && ID_PATTERN.test(rawGroup['id']) ? rawGroup['id'] : undefined;
      const items = parseItems(rawGroup['items']);
      /* 空组要留着：feature 用 place.group 指过来，组里暂时没 items 是正常的，
       * 丢掉会让所有指向它的 feature 都变成「group 不存在」。 */
      if (!items.length && !groupId) continue;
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
      const icon =
        typeof rawIcon === 'string' && /^[A-Za-z][A-Za-z0-9_-]*$/.test(rawIcon.trim()) ? rawIcon.trim() : undefined;
      if (typeof rawIcon === 'string' && rawIcon.trim() && !icon) warnings.push(`页签 "${id}" 的 icon 非法，已忽略`);
      const groups = parseGroups(rawTab, `页签 "${id}"`);
      if (!groups.length) continue;
      seenTabs.add(id);
      tabs.push({ id, title: tabTitle, ...(icon ? { icon } : {}), groups });
    }
  } else {
    warnings.push('缺少 tabs 数组');
  }

  if (!tabs.length) return { config: null, warnings: [...warnings, '没有任何可用的配置项'] };

  const items = tabs.flatMap((tab) => tab.groups.flatMap((group) => group.items));
  const itemIds = new Set(items.map((item) => item.id));
  for (const item of items) {
    for (const depId of Object.keys(item.showWhen ?? {})) {
      /* env.* 是运行时环境值，本来就没有对应配置项。 */
      if (depId.startsWith(ENV_PREFIX)) continue;
      if (!itemIds.has(depId)) warnings.push(`"${item.id}" 的 showWhen 依赖 "${depId}" 不存在`);
    }
  }

  return { config: { ...(title ? { title } : {}), ...(features ? { features } : {}), tabs, texts }, warnings };
}
