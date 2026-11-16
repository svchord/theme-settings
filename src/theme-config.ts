/**
 * 主题配置：theme-setting.json 的形状、校验与加载。
 *
 * 主题作者把文件放在主题根目录（与 theme.json 同级），插件用静态路由
 * /appearance/themes/<name>/theme-setting.json 读——不依赖工作区的磁盘布局，
 * 浏览器端和移动端同一套路径。
 *
 * 校验策略是「跳过坏项、保住好项」：一个主题文件写错一条不该让整个面板打不开。
 */

export type SettingValue = boolean | string;

export type SettingValues = Record<string, SettingValue>;

/**
 * 文案字段：字符串，或与思源清单同形的 i18n 对象（{ "default": "...", "zh-CN": "..." }）。
 * 复用清单的写法，主题作者不用学第二套约定。
 */
export type I18nText = string | Record<string, string>;

/**
 * 文案来源：配置里写字符串字面量，或写 "$key" 引用 theme-setting.i18n.json。
 * 用前缀而不是裸 key，是为了让「字面量」和「引用」一眼可分——主题作者写
 * title: "风格" 时不该被当成去 i18n 文件里查 "风格"。
 */
export const I18N_PREFIX = '$';

/** 文案表：{ "style.title": { "default": "Style", "zh-CN": "风格" } }。 */
export type TextTable = Record<string, I18nText>;

/**
 * 解析文案。value 是 "$key" 时从文案表取，否则按字面量/i18n 对象处理。
 * 表里查不到时原样返回 key，便于主题作者发现漏配。
 */
export function resolveText(value: I18nText | undefined, lang: string, table?: TextTable): string {
  if (typeof value === 'string' && value.startsWith(I18N_PREFIX) && table) {
    const key = value.slice(I18N_PREFIX.length);
    const entry = table[key];
    return entry === undefined ? key : resolveText(entry, lang);
  }
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  const direct = value[lang];
  if (typeof direct === 'string' && direct) return direct;
  const base = lang.split('-')[0];
  if (base !== lang && typeof value[base] === 'string' && value[base]) return value[base];
  if (typeof value['default'] === 'string' && value['default']) return value['default'];
  const first = Object.values(value).find((entry) => typeof entry === 'string' && entry);
  return first ?? '';
}

export interface ApplyRule {
  /**
   * attribute: 写 <html> 属性；class: 切 <html> 的类名；variable: 注入 CSS 自定义属性；
   * palette: 用种子色生成整套 M3 调色板，覆盖 --md-ref-palette-*（主题的 --rc-color-* 通过 var() 自动跟随）。
   */
  kind: 'attribute' | 'class' | 'variable' | 'palette';
  /** palette 目标不需要 name。 */
  name: string;
  /** switch 打开/关闭时写入的值；select 只用 name + 选中值。 */
  on?: string;
  off?: string;
  /** palette 的生成器；目前只有 m3。 */
  generator?: 'm3';
  /** palette 要输出的 tone 档位；缺省用插件内置的 M3 标准集合。 */
  tones?: number[];
}

export interface ConfigItem {
  id: string;
  type: 'switch' | 'select' | 'color';
  title: I18nText;
  description?: I18nText;
  default: SettingValue;
  options?: Array<{ value: string; label: I18nText }>;
  apply: ApplyRule;
  /** 依赖：键为别的 item id，值为期望取值；数组表示命中其一，多个键为 AND。 */
  showWhen?: Record<string, SettingValue | SettingValue[]>;
}

/** 一个页签：侧栏里的一项，以及它自己的配置项。 */
/** 一个配置分组：原生设置页的 .config-group，标题 + 一组配置项。 */
export interface ConfigGroup {
  id?: string;
  /** 分组标题；不写则无标题（原生也允许无标题分组）。 */
  title?: I18nText;
  items: ConfigItem[];
}

export interface ConfigTab {
  id: string;
  title: I18nText;
  /** 侧栏图标（思源 symbol id，如 iconTheme）；缺省用调色板图标。 */
  icon?: string;
  groups: ConfigGroup[];
}

export interface ThemeConfig {
  title?: I18nText;
  /** 页签列表，顺序即侧栏顺序。 */
  tabs: ConfigTab[];
  /** 文案表，来自同目录的 theme-setting.i18n.json；缺省为空。 */
  texts: TextTable;
}

/** 所有页签的配置项拉平：取值校验、依赖查找、应用规则都要看到全量。 */
export function allItems(config: ThemeConfig): ConfigItem[] {
  return config.tabs.flatMap((tab) => tab.groups.flatMap((group) => group.items));
}

export interface LoadResult {
  config: ThemeConfig | null;
  warnings: string[];
}

const ID_PATTERN = /^[A-Za-z0-9_-]+$/;

const HEX_PATTERN = /^#[0-9a-fA-F]{6}$/;

/** color 类型的取值必须是 #rrggbb；不接受简写与命名色，避免下游解析分叉。 */
export const isHexColor = (value: string): boolean => HEX_PATTERN.test(value);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 主题名 → 配置地址。名字里可能有空格（"My Theme"），必须编码。 */
export function configUrl(themeName: string): string {
  return `/appearance/themes/${encodeURIComponent(themeName)}/theme-setting.json`;
}

/** 文案文件与配置文件同目录、同前缀。 */
export function textUrl(themeName: string): string {
  return `/appearance/themes/${encodeURIComponent(themeName)}/theme-setting.i18n.json`;
}

/** 从主题样式表的 href 提取主题名；内置主题没有 themeStyle 链接，返回 null。 */
export function themeNameFromHref(href: string | null): string | null {
  if (!href) return null;
  const match = href.match(/\/appearance\/themes\/([^/]+)\/theme\.css/);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function parseText(raw: unknown): I18nText | null {
  if (typeof raw === 'string') return raw.trim() ? raw : null;
  if (!isRecord(raw)) return null;
  const entries = Object.entries(raw).filter((entry): entry is [string, string] => typeof entry[1] === 'string');
  if (!entries.length) return null;
  const record = Object.fromEntries(entries);
  // 缺 default 时用第一个值兜底：思源按 default 回退，缺了会显示空白。
  if (!record['default']) record['default'] = entries[0][1];
  return record;
}

function parseApply(raw: unknown): ApplyRule | null {
  if (!isRecord(raw)) return null;
  const kind = raw['kind'];
  if (kind === 'palette') {
    // 生成器名必须显式写：以后要加别的色板体系时，不写就等于选错实现。
    const generator = raw['generator'];
    if (generator !== 'm3') return null;
    const tonesRaw = raw['tones'];
    const tones = Array.isArray(tonesRaw)
      ? tonesRaw.filter((tone): tone is number => typeof tone === 'number' && tone >= 0 && tone <= 100)
      : undefined;
    return { kind, name: '', generator, ...(tones?.length ? { tones } : {}) };
  }
  const name = raw['name'];
  if (kind !== 'attribute' && kind !== 'class' && kind !== 'variable') return null;
  if (typeof name !== 'string' || !name.trim()) return null;
  if (kind === 'class' && !/^[A-Za-z_][A-Za-z0-9_-]*$/.test(name)) return null;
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
    warnings.push(`${label} 的 apply 非法（需要 kind 与 name），已跳过`);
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
    };
  }

  if (type === 'switch') {
    // class 目标靠「加了类才有样式」表达开关，默认开会让首次加载没有可移除的状态。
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
  };
}

/** 把任意 JSON 收敛成 ThemeConfig；返回空 groups 表示没有可用配置。 */
export function parseThemeConfig(raw: unknown, texts: TextTable = {}): LoadResult {
  const warnings: string[] = [];
  if (!isRecord(raw)) return { config: null, warnings: ['theme-setting.json 的根节点不是对象'] };

  const title = parseText(raw['title']) ?? undefined;
  const seen = new Set<string>();
  const parseItems = (rawItems: unknown, label: string): ConfigItem[] => {
    if (!Array.isArray(rawItems)) return [];
    const parsed: ConfigItem[] = [];
    for (const [index, rawItem] of rawItems.entries()) {
      const item = parseItem(rawItem, index, warnings);
      if (!item) continue;
      if (seen.has(item.id)) {
        warnings.push(`id "${item.id}" 重复，后一个已跳过`);
        continue;
      }
      seen.add(item.id);
      parsed.push(item);
    }
    if (!parsed.length) warnings.push(`${label} 没有可用的配置项`);
    return parsed;
  };

  const rawTabs = raw['tabs'];
  const tabs: ConfigTab[] = [];

  /** 页签必须给 groups；每组至少要有一条可用配置项。 */
  const parseGroups = (rawTab: Record<string, unknown>, label: string): ConfigGroup[] => {
    const rawGroups = rawTab['groups'];
    const groups: ConfigGroup[] = [];
    if (!Array.isArray(rawGroups)) {
      warnings.push(`${label} 缺少 groups 数组`);
      return groups;
    }
    for (const [index, rawGroup] of rawGroups.entries()) {
      if (!isRecord(rawGroup)) continue;
      const groupTitle = parseText(rawGroup['title']);
      const groupId =
        typeof rawGroup['id'] === 'string' && ID_PATTERN.test(rawGroup['id']) ? rawGroup['id'] : undefined;
      const items = parseItems(rawGroup['items'], `${label} 第 ${index + 1} 组`);
      if (!items.length) continue;
      groups.push({
        ...(groupId ? { id: groupId } : {}),
        ...(groupTitle ? { title: groupTitle } : {}),
        items,
      });
    }
    return groups;
  };

  if (Array.isArray(rawTabs)) {
    for (const [index, rawTab] of rawTabs.entries()) {
      if (!isRecord(rawTab)) continue;
      const id = rawTab['id'];
      if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
        warnings.push(`第 ${index + 1} 个页签的 id 非法，已跳过`);
        continue;
      }
      const tabTitle = parseText(rawTab['title']);
      if (!tabTitle) {
        warnings.push(`页签 "${id}" 缺少 title，已跳过`);
        continue;
      }
      const icon = typeof rawTab['icon'] === 'string' && rawTab['icon'].trim() ? rawTab['icon'].trim() : undefined;
      const groups = parseGroups(rawTab, `页签 "${id}"`);
      if (!groups.length) continue;
      tabs.push({ id, title: tabTitle, ...(icon ? { icon } : {}), groups });
    }
  } else {
    warnings.push('缺少 tabs 数组');
  }

  if (!tabs.length) return { config: null, warnings: [...warnings, '没有任何可用的配置项'] };
  return { config: { ...(title ? { title } : {}), tabs, texts }, warnings };
}

async function fetchJson(url: string): Promise<unknown | null> {
  try {
    const response = await fetch(url, { cache: 'no-store' });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

function parseTextTable(raw: unknown): TextTable {
  if (!isRecord(raw)) return {};
  const table: TextTable = {};
  for (const [key, value] of Object.entries(raw)) {
    const parsed = parseText(value);
    if (parsed) table[key] = parsed;
  }
  return table;
}

/** 读取当前主题的配置。主题没提供文件时返回 null（不是错误）。 */
export async function loadThemeConfig(themeName: string): Promise<LoadResult> {
  let response: Response;
  try {
    response = await fetch(configUrl(themeName), { cache: 'no-store' });
  } catch (error) {
    return { config: null, warnings: [`读取主题配置失败：${String(error)}`] };
  }
  if (!response.ok) return { config: null, warnings: [] };

  let raw: unknown;
  try {
    raw = await response.json();
  } catch (error) {
    return { config: null, warnings: [`theme-setting.json 不是合法 JSON：${String(error)}`] };
  }

  // 文案表是可选文件：没有就按字面量渲染，不影响配置本身。
  const texts = parseTextTable(await fetchJson(textUrl(themeName)));
  return parseThemeConfig(raw, texts);
}
