import type { ConfigGroup, SettingValues, ThemeConfig } from '../config/types';
import { DisposableStore } from '../lifecycle';
import type { ThemeFeature } from './types';
import { isVisible } from '../apply/values';

interface ActiveFeature {
  key: string;
  cleanup: () => void;
}

/**
 * 把 feature 自带的设置项合并到它声明的 tab/group。
 *
 * 引用失效一律警告并跳过，不静默落到第一个 tab：主题写错 place 时用户
 * 必须能在面板里看到，否则功能看着开了其实没生效。
 */
export function mergeFeatureSettings(
  config: ThemeConfig,
  features: ReadonlyMap<string, ThemeFeature>
): { config: ThemeConfig; warnings: string[] } {
  const warnings: string[] = [];
  const tabs = config.tabs.map((tab) => ({
    ...tab,
    groups: tab.groups.map((group) => ({ ...group, items: [...group.items] })),
  }));

  for (const entry of config.features ?? []) {
    const feature = features.get(entry.id);
    if (!feature) {
      warnings.push(`未知主题功能 "${entry.id}"`);
      continue;
    }
    if (!feature.settings?.length) continue;
    if (!entry.place) {
      warnings.push(`功能 "${entry.id}" 有设置项但没写 place，设置项未显示`);
      continue;
    }

    const tab = tabs.find((candidate) => candidate.id === entry.place?.tab);
    if (!tab) {
      warnings.push(`功能 "${entry.id}" 指定的 tab "${entry.place.tab}" 不存在，设置项未显示`);
      continue;
    }

    const group = entry.place.group ? tab.groups.find((candidate) => candidate.id === entry.place?.group) : undefined;
    if (entry.place.group && !group) {
      warnings.push(`功能 "${entry.id}" 指定的 group "${entry.place.group}" 不存在，设置项未显示`);
      continue;
    }

    const settings = entry.when
      ? feature.settings.map((item) => ({ ...item, showWhen: { ...item.showWhen, ...entry.when } }))
      : feature.settings;
    if (group) {
      group.items.push(...settings);
    } else {
      const nextGroup: ConfigGroup = {
        id: `feature-${entry.id}`,
        title: feature.title ?? entry.id,
        items: settings,
      };
      tab.groups.push(nextGroup);
    }
  }

  return { config: { ...config, tabs }, warnings };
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

  sync(
    config: ThemeConfig | null,
    getValues: () => SettingValues = () => ({}),
    getEnv: () => SettingValues = () => ({})
  ): void {
    const wanted = new Map((config?.features ?? []).map((entry) => [entry.id, entry]));
    this.warnings = [];

    for (const [id, entry] of this.active) {
      if (!wanted.has(id)) {
        entry.cleanup();
        this.active.delete(id);
      }
    }

    if (!config) return;

    for (const [id, entry] of wanted) {
      const feature = this.features.get(id);
      if (!feature) {
        this.warnings.push(`未知主题功能 "${id}"`);
        continue;
      }

      if (
        entry.when &&
        !isVisible(
          { id: `feature-${id}`, type: 'switch', title: id, default: true, showWhen: entry.when },
          config,
          getValues(),
          getEnv()
        )
      ) {
        const existing = this.active.get(id);
        existing?.cleanup();
        this.active.delete(id);
        continue;
      }

      const options = entry.options ?? {};
      const key = JSON.stringify(options);
      const existing = this.active.get(id);
      if (existing && existing.key === key) continue;
      existing?.cleanup();

      const disposables = new DisposableStore();
      try {
        feature.mount({ root: this.root, config, options, getValues, disposables });
      } catch (error) {
        disposables.dispose();
        this.warnings.push(`主题功能 "${id}" 启动失败：${String(error)}`);
        continue;
      }

      this.active.set(id, {
        key,
        cleanup: () => disposables.dispose(),
      });
    }
  }

  dispose(): void {
    for (const entry of this.active.values()) entry.cleanup();
    this.active.clear();
    this.warnings = [];
  }
}
