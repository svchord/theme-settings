import type { SettingValues, ThemeConfig } from '../config/types';
import { matchesWhen } from '../apply/values';
import { DisposableStore } from '../lifecycle';
import type { ThemeFeature } from './types';

const EMPTY_OPTIONS = Object.freeze({});

interface ActiveFeature {
  options: Record<string, unknown>;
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

  private release(id: string, disposables: DisposableStore): void {
    try {
      disposables.dispose();
    } catch (error) {
      this.warnings.push('主题功能 "' + id + '" 清理失败：' + String(error));
    }
  }

  sync(config: ThemeConfig | null, values: SettingValues = {}, env: SettingValues = {}): void {
    this.warnings = [];
    const wanted = new Map<string, { feature: ThemeFeature; options: Record<string, unknown>; key: string }>();
    if (config) {
      for (const { id, when, options = EMPTY_OPTIONS } of config.features ?? []) {
        const feature = this.features.get(id);
        if (!feature) {
          this.warnings.push(`未知主题功能 "${id}"`);
          continue;
        }
        if (!when || matchesWhen(when, config, values, env)) {
          const current = this.active.get(id);
          const key = current?.options === options ? current.key : JSON.stringify(options);
          wanted.set(id, { feature, options, key });
        }
      }
    }

    // 先卸载旧实例，避免两个功能在同一轮切换时同时接管宿主节点。
    for (const [id, active] of this.active) {
      const next = wanted.get(id);
      if (next?.key === active.key) {
        active.options = next.options;
        continue;
      }
      this.active.delete(id);
      this.release(id, active.disposables);
    }

    for (const [id, { feature, options, key }] of wanted) {
      if (this.active.has(id)) continue;
      const disposables = new DisposableStore();
      try {
        feature.mount({ root: this.root, options, disposables });
        this.active.set(id, { key, options, disposables });
      } catch (error) {
        this.release(id, disposables);
        this.warnings.push(`主题功能 "${id}" 启动失败：${String(error)}`);
      }
    }
  }

  dispose(): void {
    this.sync(null);
  }
}
