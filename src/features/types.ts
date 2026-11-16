import type { ConfigItem, I18nText, SettingValues, ThemeConfig } from '../config/types';

export interface FeatureContext {
  root: HTMLElement;
  config: ThemeConfig;
  options: Record<string, unknown>;
  getValues(): SettingValues;
  signal: AbortSignal;
}

export interface ThemeFeature {
  id: string;
  title?: I18nText;
  /** feature 自己声明固定设置项，主题作者不需要写 type/text。 */
  settings?: ConfigItem[];
  mount(context: FeatureContext): void | (() => void);
}
