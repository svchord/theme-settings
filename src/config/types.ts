export type SettingValue = boolean | string;

export type SettingValues = Record<string, SettingValue>;

export type I18nText = string | Record<string, string>;

export type TextTable = Record<string, I18nText>;

export interface DomApplyRule {
  kind: 'attribute' | 'class' | 'variable';
  name: string;
  on?: string;
  off?: string;
}

export interface PaletteApplyRule {
  kind: 'palette';
  generator: string;
  schemeFrom?: string;
  tones?: number[];
}

export type ApplyRule = DomApplyRule | PaletteApplyRule;

export type ConditionMap = Record<string, SettingValue | SettingValue[]>;

export interface ConfigItem {
  id: string;
  type: 'switch' | 'select' | 'color';
  title: I18nText;
  description?: I18nText;
  default: SettingValue;
  options?: Array<{ value: string; label: I18nText }>;
  /** 省略时只参与条件求值（驱动 showWhen / feature.when）；color 类型必须提供 palette apply。 */
  apply?: ApplyRule;
  showWhen?: ConditionMap;
  /**
   * 条件命中时控件禁用、行保留，并给出原因。
   * showWhen 用于完全不适用时隐藏；disabledWhen 用于保留入口但说明暂时不可用的原因。
   */
  disabledWhen?: Array<{
    when: ConditionMap;
    reason: I18nText;
  }>;
  /** 条件成立时强制使用这个值（不写回存储，条件消失后恢复原选择）。 */
  force?: { value: SettingValue; when: ConditionMap };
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

export interface FeatureEntry {
  id: string;
  /** 省略时继承内置 feature 的 when；null 表示显式清空内置条件（merge 后移除该字段）。 */
  when?: ConditionMap | null;
  options?: Record<string, unknown>;
}

export interface ThemeConfig {
  /** 数组而不是字典：schema 才能用 oneOf 给每个 feature 单独的严格结构。 */
  features?: FeatureEntry[];
  tabs: ConfigTab[];
  texts: TextTable;
}

export interface LoadResult {
  config: ThemeConfig | null;
  warnings: string[];
}
