export type SettingValue = boolean | string;

export type SettingValues = Record<string, SettingValue>;

export type I18nText = string | Record<string, string>;

export type TextTable = Record<string, I18nText>;

export type DomApplyRule = ({ kind: 'attribute' } | { kind: 'class' } | { kind: 'variable' }) & {
  name: string;
  on?: string;
  off?: string;
};

export interface PaletteApplyRule {
  kind: 'palette';
  generator: string;
  /**
   * 提供配色风格的 select 设置项 ID；该下拉项并入取色浮层，不再单独成行，
   * 种子的 disabledWhen / force 由浮层接管，设置行本身不再禁用。
   */
  schemeFrom?: string;
  tones?: number[];
}

export type ApplyRule = DomApplyRule | PaletteApplyRule;

export type ConditionMap = Record<string, SettingValue | SettingValue[]>;

export interface ForceRule {
  value: SettingValue;
  when: ConditionMap;
}

interface ItemFields {
  id: string;
  title: I18nText;
  description?: I18nText;
  showWhen?: ConditionMap;
  /**
   * 条件命中时控件禁用、行保留，并给出原因。
   * showWhen 用于完全不适用时隐藏；disabledWhen 用于保留入口但说明暂时不可用的原因。
   */
  disabledWhen?: Array<{
    when: ConditionMap;
    reason: I18nText;
  }>;
  /**
   * 条件成立时强制使用这个值（不写回存储，条件消失后恢复原选择）。
   * 可声明多条规则按顺序匹配第一条命中的，用于同一项在不同条件下锁定为不同值。
   */
  force?: ForceRule | ForceRule[];
}

export type ConfigItem = ItemFields &
  (
    | { type: 'switch'; default: boolean; apply?: DomApplyRule; options?: never }
    | {
        type: 'select';
        default: string;
        apply?: DomApplyRule;
        options: Array<{ value: string; label: I18nText; group?: I18nText }>;
      }
    | {
        type: 'color';
        default: string;
        apply: PaletteApplyRule | (DomApplyRule & { kind: 'variable' });
        options?: never;
      }
  );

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
  features?: FeatureEntry[];
  tabs: ConfigTab[];
  texts: TextTable;
}

export interface LoadResult {
  config: ThemeConfig | null;
  warnings: string[];
}
