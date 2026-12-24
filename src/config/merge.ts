import type { ConfigTab, FeatureEntry, TextTable, ThemeConfig } from './types';
import { baseConfig, BASE_TAB_ID } from './base-config';

export {
  baseConfig,
  baseItemIds,
  BASE_TAB_ID,
  MENU_ANIM_ITEM_ID,
  POPUP_ANIM_ITEM_ID,
  SUBMENU_ANIM_ITEM_ID,
  TAB_ANIM_ITEM_ID,
  TAB_STYLE_CHROME,
  TAB_STYLE_ITEM_ID,
} from './base-config';

function mergeTabs(base: ConfigTab[], theme: ConfigTab[]): ConfigTab[] {
  const themeIds = new Set(theme.map((tab) => tab.id));
  /* __base__ 由插件独占，主题声明同名页签不能替换内置开关。 */
  const customTheme = theme.filter((tab) => tab.id !== BASE_TAB_ID);
  const extraBase = base.filter((tab) => tab.id !== BASE_TAB_ID && !themeIds.has(tab.id));
  const baseTab = base.find((tab) => tab.id === BASE_TAB_ID);
  return [...(baseTab ? [baseTab] : []), ...extraBase, ...customTheme];
}

function mergeTexts(base: TextTable, theme: TextTable): TextTable {
  return { ...base, ...theme };
}

/**
 * 同 id 功能由主题声明覆盖：
 * - 省略 when：继承内置挂载条件；
 * - when 为 null：显式清空内置条件，始终挂载（解析后移除 when 字段）；
 * - options 整体替换，不做逐键深合并。
 */
function mergeFeatures(base: FeatureEntry[] = [], theme: FeatureEntry[] = []): FeatureEntry[] {
  const themeIds = new Set(theme.map((entry) => entry.id));
  return [
    ...theme.map((entry) => {
      if (entry.when === null) {
        const next = { ...entry };
        delete next.when;
        return next;
      }
      if (entry.when) return entry;
      const builtin = base.find((candidate) => candidate.id === entry.id);
      return builtin?.when ? { ...entry, when: builtin.when } : entry;
    }),
    ...base.filter((entry) => !themeIds.has(entry.id)),
  ];
}

/** 主题为 null 时也返回内置部分，保证任何主题下都有可渲染的内置设置。 */
export function mergeConfigs(theme: ThemeConfig | null, base: ThemeConfig = baseConfig): ThemeConfig {
  if (!theme) return { ...base, tabs: [...base.tabs] };

  return {
    tabs: mergeTabs(base.tabs, theme.tabs),
    features: mergeFeatures(base.features, theme.features),
    texts: mergeTexts(base.texts, theme.texts),
  };
}
