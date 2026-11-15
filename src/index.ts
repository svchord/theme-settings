import { Plugin, Setting } from 'siyuan';
import { ThemeApplier } from './apply';
import { createSettingItems, type SettingItemsHandle } from './setting-items';
import { loadStore, normalizeValues, pruneTheme, saveStore, themeValues, type Store } from './settings';
import type { SettingValue, SettingValues, ThemeConfig } from './theme-config';
import { loadThemeConfig, themeNameFromHref } from './theme-config';
import './index.css';

const SAVE_DELAY_MS = 200;

function currentThemeName(): string | null {
  return themeNameFromHref(document.getElementById('themeStyle')?.getAttribute('href') ?? null);
}

/** 思源当前界面语言，决定 i18n 文案取哪一条。 */
function currentLang(): string {
  return window.siyuan?.config?.appearance?.lang ?? 'zh-CN';
}

/** 主题切换会换掉 themeStyle 的 href（或整块替换 link），明暗切换会改 data-theme-mode。 */
function watchThemeChange(callback: () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      callback();
    }, 150);
  };

  const headObserver = new MutationObserver((records) => {
    for (const record of records) {
      if (record.type === 'attributes') {
        schedule();
        return;
      }
      for (const node of record.addedNodes) {
        if (node instanceof Element && node.id.startsWith('theme')) {
          schedule();
          return;
        }
      }
    }
  });
  headObserver.observe(document.head, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['href', 'id'],
  });

  const rootObserver = new MutationObserver(() => schedule());
  rootObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme-mode'] });

  return () => {
    headObserver.disconnect();
    rootObserver.disconnect();
    if (timer) clearTimeout(timer);
  };
}

/** 面板内容全部来自主题的 theme-setting.json，插件不认识任何具体开关。 */
export default class ThemeSettingsPlugin extends Plugin {
  private store: Store = { version: 1, themes: {} };
  private config: ThemeConfig | null = null;
  private values: SettingValues = {};
  private themeName: string | null = null;
  private applier = new ThemeApplier(document.documentElement);
  private settingItems?: SettingItemsHandle;
  private stopThemeWatch?: () => void;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private dirty = false;

  async onload() {
    this.store = await loadStore(this);
    await this.refreshTheme();
    this.stopThemeWatch = watchThemeChange(() => void this.refreshTheme());
    this.addCommand({ langKey: 'commandOpen', callback: () => this.openSetting() });
  }

  async onDataChanged() {
    this.store = await loadStore(this);
    await this.refreshTheme();
  }

  async onunload() {
    this.stopThemeWatch?.();
    this.stopThemeWatch = undefined;
    // 卸载前先把待写数据落盘：止于 debounce 窗口里的改动不能丢。
    await this.flushSave();
    this.applier.reset();
  }

  private async refreshTheme(force = false): Promise<void> {
    const themeName = currentThemeName();
    const themeChanged = themeName !== this.themeName;
    this.themeName = themeName;

    // 打开面板时强制重读：主题作者刚改过 theme-setting.json 不该等下一次重载插件。
    if (force || themeChanged || !this.config) {
      if (!themeName) {
        this.config = null;
      } else {
        const result = await loadThemeConfig(themeName);
        this.config = result.config;
      }
    }

    this.values = themeValues(this.store, this.themeName, this.config);
    this.applier.apply(this.config ?? { items: [], texts: {} }, this.values);

    // 主题改版后配置项可能变少，旧键在读取时就清掉并落盘。
    if (this.themeName && this.config && pruneTheme(this.store, this.themeName, this.config)) {
      await saveStore(this, this.store);
    }

    this.buildSetting();
  }

  private buildSetting(): void {
    const setting = new Setting({});

    if (!this.config) {
      setting.addItem({
        title: this.t('noConfig.title'),
        description: this.t('noConfig.description').replace('{theme}', this.themeName ?? ''),
      });
      this.setting = setting;
      this.settingItems = undefined;
      return;
    }

    this.settingItems = createSettingItems({
      config: this.config,
      values: this.values,
      lang: currentLang(),
      onChange: this.handleChange,
    });
    for (const item of this.settingItems.items) setting.addItem(item);
    this.setting = setting;
  }

  /** 打开前重读一次配置：主题文件可能刚改过，插件不缓存旧版本。 */
  openSetting(): void {
    void this.refreshTheme(true).finally(() => super.openSetting());
  }

  private readonly handleChange = (id: string, value: SettingValue) => {
    if (!this.config) return;
    const next = normalizeValues(this.config, { ...this.values, [id]: value });
    if (next[id] === this.values[id]) return;

    this.values = next;
    this.applier.apply(this.config, this.values);
    this.settingItems?.update(this.values);

    this.dirty = true;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = undefined;
      void this.flushSave();
    }, SAVE_DELAY_MS);
  };

  /** 把当前主题的值写回 store 并落盘；onunload 与 debounce 共用。 */
  private async flushSave(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
    }
    if (!this.dirty) return;
    this.dirty = false;
    if (this.themeName) this.store.themes[this.themeName] = this.values;
    await saveStore(this, this.store);
  }

  private readonly t = (key: string): string => {
    let node: unknown = this.i18n;
    for (const part of key.split('.')) {
      if (!node || typeof node !== 'object') return key;
      node = (node as Record<string, unknown>)[part];
    }
    return typeof node === 'string' ? node : key;
  };
}
