import type { ConfigItem, I18nText, SettingValues, ThemeConfig } from '../config/types';
import type { DisposableStore } from '../lifecycle';

export interface FeatureContext {
  root: HTMLElement;
  config: ThemeConfig;
  options: Record<string, unknown>;
  getValues(): SettingValues;
  /** 注册的副作用在 feature 卸载时统一回收；已卸载时注册会立即执行。 */
  disposables: DisposableStore;
}

export interface ThemeFeature {
  id: string;
  title?: I18nText;
  /** feature 自己声明固定设置项，主题作者不需要写 type/text。 */
  settings?: ConfigItem[];
  mount(context: FeatureContext): void;
}
