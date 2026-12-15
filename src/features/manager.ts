import type { SettingValues, ThemeConfig } from '../config/types';
import { matchesWhen } from '../apply/values';
import { DisposableStore } from '../lifecycle';
import type { ThemeFeature } from './types';

interface ActiveFeature {
  key: string;
  disposables: DisposableStore;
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

  sync(config: ThemeConfig | null, values: SettingValues = {}, env: SettingValues = {}): void {
    this.warnings = [];
    const wanted = new Map<string, { feature: ThemeFeature; options: Record<string, unknown>; key: string }>();
    if (config) {
      for (const { id, when, options = {} } of config.features ?? []) {
        const feature = this.features.get(id);
        if (!feature) {
          this.warnings.push(`未知主题功能 "${id}"`);
          continue;
        }
        if (!when || matchesWhen(when, config, values, env)) {
          wanted.set(id, { feature, options, key: JSON.stringify(options) });
        }
      }
    }

    // 先卸载旧实例，避免两个功能在同一轮切换时同时接管宿主节点。
    for (const [id, active] of this.active) {
      if (wanted.get(id)?.key === active.key) continue;
      this.active.delete(id);
      active.disposables.dispose();
    }

    for (const [id, { feature, options, key }] of wanted) {
      if (this.active.has(id)) continue;
      const disposables = new DisposableStore();
      try {
        feature.mount({ root: this.root, options, disposables });
        this.active.set(id, { key, disposables });
      } catch (error) {
        disposables.dispose();
        this.warnings.push(`主题功能 "${id}" 启动失败：${String(error)}`);
      }
    }
  }

  dispose(): void {
    this.sync(null);
  }
}
