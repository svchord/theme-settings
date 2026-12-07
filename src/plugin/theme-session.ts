import type { LoadResult, SettingValue, SettingValues, ThemeConfig } from '../config/types';
import { baseItemIds } from '../config/merge';
import { BASE_NAMESPACE, normalizeValues, pruneBase, pruneTheme, themeValues, type Store } from '../store';

const SAVE_DELAY_MS = 200;

export interface ThemeSessionHost {
  getThemeName(): string | null;
  /** 只读运行时环境值（env.*），见 src/env.ts。 */
  getEnvValues(): SettingValues;
  loadStore(): Promise<Store>;
  saveStore(store: Store): Promise<void>;
  loadConfig(themeName: string): Promise<LoadResult>;
  apply(config: ThemeConfig | null, values: SettingValues, env: SettingValues): string[];
}

/**
 * 主题状态机：持有「当前主题 + 配置 + 值 + 待保存值」，插件类只负责装配和面板。
 * pending 按主题名分桶，避免切主题时把上一套主题的改动写进新主题。
 */
export class ThemeSession {
  private store: Store = {};
  private config: ThemeConfig | null = null;
  private configWarnings: string[] = [];
  private applyWarnings: string[] = [];
  private values: SettingValues = {};
  private themeName: string | null = null;
  private pending = new Map<string, SettingValues>();
  private saveTimer: ReturnType<typeof setTimeout> | undefined;
  private generation = 0;

  constructor(private readonly host: ThemeSessionHost) {}

  get currentConfig(): ThemeConfig | null {
    return this.config;
  }

  get currentValues(): SettingValues {
    return this.values;
  }

  /** 只读运行时环境值，每次现取——宿主切开关只改 body class，没有缓存的意义。 */
  get currentEnv(): SettingValues {
    return this.host.getEnvValues();
  }

  get currentWarnings(): readonly string[] {
    return [...this.configWarnings, ...this.applyWarnings];
  }

  async init(): Promise<void> {
    this.store = await this.host.loadStore();
    await this.refresh(true);
  }

  async reload(): Promise<void> {
    await this.flush();
    this.store = await this.host.loadStore();
    await this.refresh(false);
  }

  async refresh(force = false): Promise<void> {
    const generation = ++this.generation;
    await this.flush();
    if (generation !== this.generation) return;

    const themeName = this.host.getThemeName();
    const previous = this.themeName;
    this.themeName = themeName;

    if (force || themeName !== previous || !this.config) {
      if (!themeName) {
        this.config = null;
        this.configWarnings = [];
        this.applyWarnings = [];
      } else {
        const result = await this.host.loadConfig(themeName);
        if (generation !== this.generation) return;
        this.config = result.config;
        this.configWarnings = result.warnings;
      }
    }

    if (generation !== this.generation) return;
    this.values = themeValues(this.store, this.themeName, this.config, baseItemIds());
    this.applyWarnings = this.host.apply(this.config, this.values, this.currentEnv);

    let pruned = false;
    if (this.themeName && this.config && pruneTheme(this.store, this.themeName, this.config)) pruned = true;
    if (pruneBase(this.store, baseItemIds())) pruned = true;
    if (pruned) await this.host.saveStore(this.store);
  }

  setValue(id: string, value: SettingValue): boolean {
    if (!this.config) return false;
    const next = normalizeValues(this.config, { ...this.values, [id]: value });
    if (next[id] === this.values[id]) return false;

    this.values = next;
    this.applyWarnings = this.host.apply(this.config, this.values, this.currentEnv);
    /* 内置配置项的值跨主题共享，写进保留命名空间；其余写当前主题。 */
    const bucket = baseItemIds().has(id) ? BASE_NAMESPACE : this.themeName;
    if (bucket) this.pending.set(bucket, next);
    this.scheduleSave();
    return true;
  }

  async flush(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
    }
    if (!this.pending.size) return;
    for (const [theme, values] of this.pending) this.store[theme] = values;
    this.pending.clear();
    await this.host.saveStore(this.store);
  }

  async dispose(): Promise<void> {
    await this.flush();
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      void this.flush();
    }, SAVE_DELAY_MS);
  }
}
