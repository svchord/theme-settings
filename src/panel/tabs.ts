import type { PanelTab } from './panel';

/**
 * 空组不渲染：主题可以声明占位组等 feature 填充，没有 feature 指向它时就只剩
 * 一个标题。全部被过滤掉时保留原样，避免面板变成空白。
 */
export function withoutEmptyGroups(tabs: PanelTab[]): PanelTab[] {
  const nonEmpty = tabs
    .map((tab) => ({ ...tab, groups: tab.groups.filter((group) => group.items.length > 0) }))
    .filter((tab) => tab.groups.length > 0);
  return nonEmpty.length ? nonEmpty : tabs;
}
