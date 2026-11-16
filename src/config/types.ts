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

export interface ThemeConfig {
  title?: I18nText;
  /** feature id -> feature options；插件按注册表启用，不按主题名判断。 */
  features?: Record<string, Record<string, unknown>>;
  tabs: ConfigTab[];
  texts: TextTable;
}

export interface LoadResult {
  config: ThemeConfig | null;
  warnings: string[];
}
