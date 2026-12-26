import { findItem } from '../config/items';
import { resolveValue } from '../apply/values';
import { baseItemIds, mergeConfigs } from '../config/merge';
import type { LoadResult, SettingValue, SettingValues, ThemeConfig } from '../config/types';
import { migrateColorScheme } from '../features/m3-scheme';
import { BASE_NAMESPACE, themeValues, withStoreLock, type Store } from '../store';
import { withTimeout } from '../timeout';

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
  private pending = new Map<string, { config: ThemeConfig; values: SettingValues }>();
  private saveTimer?: ReturnType<typeof setTimeout>;
  private storageTask?: Promise<void>;
  private saveWait?: Promise<void>;
  private reloadRequested = false;
  private saveRequested = false;
  private loaded = false;
  private generation = 0;
  private disposed = false;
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

  async reload(): Promise<void> {
    if (this.disposed) return;
    await this.syncStorage(true);
    if (this.disposed) return;
    if (!this.config || this.host.getThemeName() !== this.themeName) await this.refresh();
    else this.restoreValues();
  }

  async refresh(): Promise<void> {
    if (this.disposed) return;
    const generation = ++this.generation;
    const name = this.host.getThemeName();
    this.configLoading = true;
    if (name !== this.themeName && this.pending.size) await this.flush();
    if (generation !== this.generation) return;
    const result = name ? await this.host.loadConfig(name) : null;
    if (generation !== this.generation || name !== this.host.getThemeName()) return;

    /* 主题名、配置必须同时切换；内容未变时复用 config 引用，避免重开面板后重建 DOM 打断焦点。 */
    this.configWarnings = result?.warnings ?? [];
    const configFailed = !result?.config && this.configWarnings.length > 0;
    const rawJson = result?.config ? JSON.stringify(result.config) : null;
    const keepStale = configFailed && name === this.themeName && this.config !== null;
    if (!keepStale && (name !== this.themeName || !this.config || rawJson !== this.rawConfigJson)) {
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
    void this.refresh();
    if (this.storeWarning && this.pending.size) void this.flush();
    else if (!this.loaded) void this.reload();
  }

  updateEnv(env = this.host.getEnvValues()): void {
    if (this.disposed || this.host.getThemeName() !== this.themeName) return;
    this.env = env;
    try {
      this.applyWarnings = this.host.apply(this.config, this.values, env);
      this.host.changed?.();
    } catch (error) {
      console.error('主题设置界面更新失败', error);
    }
  }

  setValue(id: string, value: SettingValue): boolean {
    if (this.disposed || !this.config || this.host.getThemeName() !== this.themeName) return false;
    const item = findItem(this.config, id);
    const bucket = BASE_IDS.has(id) ? BASE_NAMESPACE : this.themeName;
    if (!item || !bucket) return false;
    if (item.type === 'color' && typeof value === 'string') value = value.toLowerCase();
    if (value === this.values[id] || value !== resolveValue(item, { [id]: value })) return false;

    this.values = { ...this.values, [id]: value };
    const pending = this.pending.get(bucket);
    // 普通项的编辑不能替换未保存种子所依据的配色规则。
    const config = item.apply?.kind === 'palette' ? this.config : (pending?.config ?? this.config);
    this.pending = new Map(this.pending).set(bucket, { config, values: { ...pending?.values, [id]: value } });
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), SAVE_DELAY_MS);
    this.updateEnv();
    return true;
  }

  async flush(): Promise<void> {
    clearTimeout(this.saveTimer);
    if (!this.pending.size) return;
    const previous = this.storeWarning;
    await this.syncStorage(false);
    if (!this.disposed) this.restoreValues(previous === this.storeWarning);
  }

  private syncStorage(reload: boolean): Promise<void> {
    this.reloadRequested ||= reload;
    this.saveRequested ||= this.pending.size > 0;
    const task = (this.storageTask ??= this.runStorage());
    if (!this.pending.size) return task;
    // 超时只结束界面等待，不会释放仍在写入的锁。
    return (this.saveWait ??= withTimeout(() => task, '保存超时，正在等待上一次写入确认，后续修改已排队。').catch(
      (error) => {
        this.storeWarning = String(error);
        this.saveWait = undefined;
        void task.then(() => {
          if (!this.disposed && !this.storageTask) this.restoreValues();
        });
      }
    ));
  }

  private async runStorage(): Promise<void> {
    try {
      do {
        this.reloadRequested = false;
        this.saveRequested = false;
        if (!this.pending.size) {
          await this.readStore();
          continue;
        }
        const pending = this.pending;
        try {
          await withStoreLock((ownsLock) => this.savePending(ownsLock));
        } catch (error) {
          this.storeWarning = '保存设置失败，再次打开面板或修改设置时重试。' + String(error);
        }
        // 同一批修改触发的关闭、隐藏、卸载共享结果，失败也不重复写入。
        if (pending === this.pending && this.pending.size) break;
      } while (this.reloadRequested || (this.saveRequested && this.pending.size));
    } finally {
      this.storageTask = undefined;
      this.saveWait = undefined;
    }
  }

  private async savePending(ownsLock: () => boolean): Promise<void> {
    await this.readStore();
    if (!this.loaded) return;
    if (!ownsLock()) throw new Error('其他窗口正在保存设置。');
    const batch = this.pending;
    const snapshot = this.snapshot();
    await this.host.saveStore(snapshot);
    this.store = snapshot;
    this.storeWarning = '';
    // 写入期间仍可编辑，仅确认这次实际保存的键。
    for (const [bucket, changes] of batch) {
      const pending = this.pending.get(bucket)!.values;
      for (const [id, value] of Object.entries(changes.values)) {
        if (pending[id] === value) delete pending[id];
      }
      if (!Object.keys(pending).length) this.pending.delete(bucket);
    }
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
    // 保存前主题可能已切换或重载。旧版 auto 取决于编辑时的配色规则和写入前的磁盘种子。
    let next = this.store;
    if (this.themeName && !this.pending.has(this.themeName)) {
      next = migrateColorScheme(next, this.themeName, this.config);
    }
    for (const [bucket, { config, values }] of this.pending) {
      if (bucket !== BASE_NAMESPACE) next = migrateColorScheme(next, bucket, config);
      next = { ...next, [bucket]: { ...next[bucket], ...values } };
    }
    return next;
  }

  private restoreValues(skipUnchanged = false): void {
    const values = themeValues(this.snapshot(), this.themeName, this.config, BASE_IDS);
    if (skipUnchanged && Object.keys(values).every((id) => values[id] === this.values[id])) return;
    this.configLoading = false;
    this.values = values;
    this.updateEnv();
  }
}
