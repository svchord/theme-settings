import type { ConfigGroup, ConfigItem, SettingValues, ThemeConfig } from '../config/types';
import type { ThemeFeature } from './types';
import { isRecord } from '../config/util';
import { isVisible } from '../apply/values';

interface ActiveFeature {
  key: string;
  cleanup: () => void;
}

/** 把启用的 feature 自带设置合并到主题指定的 tab/group；主题只决定位置。 */
export function mergeFeatureSettings(config: ThemeConfig, features: ReadonlyMap<string, ThemeFeature>): ThemeConfig {
  const tabs = config.tabs.map((tab) => ({
    ...tab,
    groups: tab.groups.map((group) => ({ ...group, items: [...group.items] })),
  }));

  for (const id of Object.keys(config.features ?? {})) {
    const feature = features.get(id);
    if (!feature?.settings?.length) continue;
    const options = config.features?.[id] ?? {};
    const tabId = typeof options['tab'] === 'string' ? options['tab'] : tabs[0]?.id;
    const tab = tabs.find((entry) => entry.id === tabId) ?? tabs[0];
    if (!tab) continue;

    const groupId = typeof options['group'] === 'string' ? options['group'] : undefined;
    const group = groupId ? tab.groups.find((entry) => entry.id === groupId) : undefined;
    const groupTitle = typeof options['groupTitle'] === 'string' ? options['groupTitle'] : (feature.title ?? id);
    const showWhen = isRecord(options['showWhen'])
      ? (options['showWhen'] as NonNullable<ConfigItem['showWhen']>)
      : undefined;
    const settings = showWhen
      ? feature.settings.map((item) => ({ ...item, showWhen: { ...item.showWhen, ...showWhen } }))
      : feature.settings;
    if (group) {
      group.items.push(...settings);
    } else {
      const nextGroup: ConfigGroup = {
        id: groupId ?? `feature-${id}`,
        title: groupTitle,
        items: settings,
      };
      tab.groups.push(nextGroup);
    }
  }

  return { ...config, tabs };
}

export class FeatureManager {
  private active = new Map<string, ActiveFeature>();
  private warnings: string[] = [];

  constructor(
    private readonly root: HTMLElement,
    private readonly features: ReadonlyMap<string, ThemeFeature>
  ) {}

  get currentWarnings(): readonly string[] {
    return this.warnings;
  }

  sync(config: ThemeConfig | null, getValues: () => SettingValues = () => ({})): void {
    const wanted = config?.features ?? {};
    this.warnings = [];

    for (const [id, entry] of this.active) {
      if (!(id in wanted)) {
        entry.cleanup();
        this.active.delete(id);
      }
    }

    if (!config) return;

    for (const [id, options] of Object.entries(wanted)) {
      const feature = this.features.get(id);
      if (!feature) {
        this.warnings.push(`未知主题功能 "${id}"`);
        continue;
      }

      const showWhen = isRecord(options['showWhen'])
        ? (options['showWhen'] as NonNullable<ConfigItem['showWhen']>)
        : undefined;
      if (
        showWhen &&
        !isVisible({ id: `feature-${id}`, type: 'switch', title: id, default: true, showWhen }, config, getValues())
      ) {
        const existing = this.active.get(id);
        existing?.cleanup();
        this.active.delete(id);
        continue;
      }

      const key = JSON.stringify(options);
      const existing = this.active.get(id);
      if (existing && existing.key === key) continue;
      existing?.cleanup();

      const controller = new AbortController();
      let cleanup: void | (() => void);
      try {
        cleanup = feature.mount({ root: this.root, config, options, getValues, signal: controller.signal });
      } catch (error) {
        controller.abort();
        this.warnings.push(`主题功能 "${id}" 启动失败：${String(error)}`);
        continue;
      }

      this.active.set(id, {
        key,
        cleanup: () => {
          controller.abort();
          if (typeof cleanup === 'function') cleanup();
        },
      });
    }
  }

  dispose(): void {
    for (const entry of this.active.values()) entry.cleanup();
    this.active.clear();
    this.warnings = [];
  }
}
