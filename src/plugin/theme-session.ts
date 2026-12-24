import { findItem, resolveValue } from '../apply/values';
import { baseItemIds, mergeConfigs } from '../config/merge';
import type { LoadResult, SettingValue, SettingValues, ThemeConfig } from '../config/types';
import { BASE_NAMESPACE, migrateColorScheme, themeValues, type Store } from '../store';

const SAVE_DELAY_MS = 200;
const BASE_IDS = baseItemIds();

export interface ThemeSessionHost {
  getThemeName(): string | null;
  getEnvValues(): SettingValues;
  loadStore(): Promise<Store>;
  saveStore(store: Store): Promise<void>;
  loadConfig(themeName: string): Promise<LoadResult>;
  apply(config: ThemeConfig | null, values: SettingValues, env: SettingValues): string[];
  changed?(): void;
}

export class ThemeSession {
  private store: Store = {};
  private config: ThemeConfig | null = null;
  private configWarnings: string[] = [];
  private applyWarnings: string[] = [];
  private storeWarning = '';
  private values: SettingValues = {};
  private env: SettingValues = {};
  private themeName: string | null = null;
  private readonly pending = new Map<string, SettingValues>();
  private saveTimer?: ReturnType<typeof setTimeout>;
  private storageTask = Promise.resolve();
  private loaded = false;
  private generation = 0;
  private disposed = false;
  private configFailed = false;
  private themeConfigPresent = false;
  private configLoading = true;
  private rawConfigJson: string | null | undefined;

  constructor(private readonly host: ThemeSessionHost) {}

  get currentConfig(): ThemeConfig | null {
    return this.config;
  }

  get currentValues(): SettingValues {
    return this.values;
  }

  get currentEnv(): SettingValues {
    return this.env;
  }

  get currentWarnings(): readonly string[] {
    return [...this.configWarnings, ...this.applyWarnings];
  }

  get currentStorageWarning(): string {
    return this.storeWarning;
  }

  get hasThemeConfig(): boolean {
    return this.themeConfigPresent;
  }

  get isLoadingConfig(): boolean {
    return this.configLoading;
  }

  async init(): Promise<void> {
    await this.reload();
  }

  /** 宿主通知可能与用户编辑重叠，重读时保留尚未确认落盘的键。 */
  async reload(): Promise<void> {
    this.storageTask = this.storageTask.then(() => this.readStore());
    await this.storageTask;
    if (this.disposed) return;
    if (this.loaded && this.pending.size) {
      await this.flush();
      if (this.disposed) return;
    }
    if (!this.config || this.host.getThemeName() !== this.themeName) await this.refresh();
    else this.restoreValues();
  }

  async refresh(force = false): Promise<void> {
    if (this.disposed) return;
    const generation = ++this.generation;
    const name = this.host.getThemeName();
    if (!force && name === this.themeName && this.config && !this.configFailed) {
      this.configLoading = false;
      this.updateEnv();
      return;
    }

    this.configLoading = true;
    if (name !== this.themeName && this.pending.size) await this.flush();
    if (generation !== this.generation) return;
    const result = name ? await this.host.loadConfig(name) : null;
    if (generation !== this.generation || name !== this.host.getThemeName()) return;

    /* 主题名、配置必须同时切换；内容未变时复用 config 引用，避免重开面板后重建 DOM 打断焦点。 */
    this.configWarnings = result?.warnings ?? [];
    this.configFailed = !result?.config && this.configWarnings.length > 0;
    const rawJson = result?.config ? JSON.stringify(result.config) : null;
    const keepStale = this.configFailed && name === this.themeName && this.config !== null;
    if (!keepStale && (!this.config || rawJson !== this.rawConfigJson)) {
      this.config = result ? mergeConfigs(result.config) : null;
      this.rawConfigJson = rawJson;
      this.themeConfigPresent = result?.config != null;
    }
    this.themeName = name;
    this.restoreValues();
  }

  /** 每次打开面板重读主题 JSON，外部新增/修改配置无需切主题即可生效；同时恢复未完成的存储读写。 */
  onPanelOpen(): void {
    if (this.disposed) return;
    void this.refresh(true);
    if (this.storeWarning && this.pending.size) void this.flush();
    else if (!this.loaded) void this.reload();
  }

  updateEnv(env = this.host.getEnvValues()): void {
    if (this.disposed || this.host.getThemeName() !== this.themeName) return;
    this.env = env;
    this.applyWarnings = this.host.apply(this.config, this.values, env);
    this.host.changed?.();
  }

  setValue(id: string, value: SettingValue): boolean {
    if (this.disposed || !this.config || this.host.getThemeName() !== this.themeName) return false;
    const item = findItem(this.config, id);
    const bucket = BASE_IDS.has(id) ? BASE_NAMESPACE : this.themeName;
    if (!item || !bucket || value === this.values[id] || value !== resolveValue(item, { [id]: value })) return false;

    this.values = { ...this.values, [id]: value };
    this.pending.set(bucket, { ...this.pending.get(bucket), [id]: value });
    this.updateEnv();
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
    return true;
  }

  flush(): Promise<void> {
    clearTimeout(this.saveTimer);
    this.storageTask = this.storageTask.then(async () => {
      if (!this.pending.size) return;
      const previous = this.storeWarning;
      if (!this.loaded) await this.readStore();
      if (this.loaded) {
        const batch = new Map(this.pending);
        const snapshot = this.snapshot();
        try {
          await this.host.saveStore(snapshot);
          this.store = snapshot;
          this.storeWarning = '';
          // 同一分区在写入期间仍可编辑，已落盘的键不能继续遮住其他窗口同步来的值。
          for (const [bucket, changes] of batch) {
            const pending = this.pending.get(bucket)!;
            for (const [id, value] of Object.entries(changes)) {
              if (pending[id] === value) delete pending[id];
            }
            if (!Object.keys(pending).length) this.pending.delete(bucket);
          }
        } catch (error) {
          this.storeWarning = '保存设置失败，再次打开面板或修改设置时重试。' + String(error);
        }
      }
      if (!this.disposed && previous !== this.storeWarning) this.restoreValues();
    });
    return this.storageTask;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.generation++;
    await this.flush();
  }

  private async readStore(): Promise<void> {
    try {
      this.store = await this.host.loadStore();
      this.loaded = true;
      this.storeWarning = '';
    } catch (error) {
      this.loaded = false;
      this.storeWarning = '读取设置失败，恢复读取前不会覆盖已有设置。' + String(error);
    }
  }

  private snapshot(): Store {
    const next = { ...this.store };
    for (const [bucket, changes] of this.pending) next[bucket] = { ...next[bucket], ...changes };
    return next;
  }

  private restoreValues(): void {
    this.configLoading = false;
    this.store = migrateColorScheme(this.store, this.themeName, this.config);
    this.values = themeValues(this.snapshot(), this.themeName, this.config, BASE_IDS);
    this.updateEnv();
  }
}
