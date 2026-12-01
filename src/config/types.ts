export type SettingValue = boolean | string;

export type SettingValues = Record<string, SettingValue>;

export type I18nText = string | Record<string, string>;

export type TextTable = Record<string, I18nText>;

export interface ApplyRule {
  kind: 'attribute' | 'class' | 'variable' | 'palette';
  name: string;
  on?: string;
  off?: string;
  generator?: string;
  tones?: number[];
}

export interface ConfigItem {
  id: string;
  type: 'switch' | 'select' | 'color';
  title: I18nText;
  description?: I18nText;
  default: SettingValue;
  options?: Array<{ value: string; label: I18nText }>;
  /** feature 自带的设置项可以没有 apply，只用于取值。 */
  apply?: ApplyRule;
  showWhen?: Record<string, SettingValue | SettingValue[]>;
}

export interface ConfigGroup {
  id?: string;
  title?: I18nText;
  items: ConfigItem[];
}

export interface ConfigTab {
  id: string;
  title: I18nText;
  icon?: string;
  groups: ConfigGroup[];
}

/** 设置项要放到的位置；不写表示这个 feature 只挂载、不显示设置项。 */
export interface FeaturePlacement {
  tab: string;
  group?: string;
}

/**
 * 主题声明一个 feature。
 *
 * place 和 options 分开：place 是插件认的放置指令，options 原样传给 feature，
 * 插件不需要知道任何 feature 的参数名。
 */
export interface FeatureEntry {
  id: string;
  place?: FeaturePlacement;
  when?: Record<string, SettingValue | SettingValue[]>;
  options?: Record<string, unknown>;
}

export interface ThemeConfig {
  title?: I18nText;
  /** 数组而不是字典：schema 才能用 oneOf 给每个 feature 单独的严格结构。 */
  features?: FeatureEntry[];
  tabs: ConfigTab[];
  texts: TextTable;
}

export interface LoadResult {
  config: ThemeConfig | null;
  warnings: string[];
}
