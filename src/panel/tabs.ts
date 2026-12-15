import type { PanelTab } from './panel';

/** 空分组不显示；全部被过滤时保留原样，避免面板空白。 */
export function withoutEmptyGroups(tabs: PanelTab[]): PanelTab[] {
  const nonEmpty = tabs
    .map((tab) => ({ ...tab, groups: tab.groups.filter((group) => group.items.length > 0) }))
    .filter((tab) => tab.groups.length > 0);
  return nonEmpty.length ? nonEmpty : tabs;
}
