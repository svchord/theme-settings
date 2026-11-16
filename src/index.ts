import { Plugin } from 'siyuan';
import { ThemeApplier } from './apply';
import { SettingPanel } from './setting-panel';
import { escapeHtml } from './html';
import { createSettingItems, type SettingItemsHandle } from './setting-items';
import { loadStore, normalizeValues, pruneTheme, saveStore, themeValues, type Store } from './settings';
import type { SettingValue, SettingValues, ThemeConfig } from './theme-config';
import { loadThemeConfig, resolveText, themeNameFromHref } from './theme-config';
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
        // 只认换主题样式表的那个 <link>。不能按 id 前缀判断：插件自己注入的
        // <style id="theme-settings-vars"> 也以 theme 开头，会被误判成主题切换，
        // 于是刚改的值立刻被存储里的旧值覆盖。
        if (node instanceof HTMLLinkElement && node.id === 'themeStyle') {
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
  private store: Store = {};
  private config: ThemeConfig | null = null;
  private values: SettingValues = {};
  private themeName: string | null = null;
  private applier = new ThemeApplier(document.documentElement);
  private settingItems: SettingItemsHandle[] = [];
  private panel?: SettingPanel;
  private stopThemeWatch?: () => void;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private dirty = false;

  async onload() {
    this.store = await loadStore(this);
    await this.refreshTheme();
    this.stopThemeWatch = watchThemeChange(() => void this.refreshTheme());
    // 入口是顶部图标，不走宿主的插件设置入口（那里只能打开 Setting 生成的扁平面板）。
    this.mountEntry();
    this.addCommand({ langKey: 'commandOpen', callback: () => this.openPanel() });
  }

  /** 入口是顶部图标。`addTopBar` 两端都支持：桌面挂到 #barTop，移动端挂进「…」菜单的扩展组。 */
  private mountEntry(): void {
    this.addTopBar({
      // 与设置菜单里「外观」页签同款调色板图标。
      icon: 'iconTheme',
      title: this.t('settings.title'),
      position: 'right',
      callback: () => this.openPanel(),
    });
  }

  async onDataChanged() {
    this.store = await loadStore(this);
    await this.refreshTheme();
  }

  async onunload() {
    this.panel?.destroy();
    this.panel = undefined;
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
    this.applier.apply(this.config ?? { tabs: [], texts: {} }, this.values);

    // 主题改版后配置项可能变少，旧键在读取时就清掉并落盘。
    if (this.themeName && this.config && pruneTheme(this.store, this.themeName, this.config)) {
      await saveStore(this, this.store);
    }

    this.buildPanel();
  }

  private buildPanel(): void {
    const panel = new SettingPanel({
      title: this.t('settings.title'),
      searchPlaceholder: this.t('settings.search'),
    });
    this.settingItems = [];

    if (!this.config) {
      panel.setTabs([
        {
          id: 'main',
          title: this.t('settings.title'),
          groups: [
            {
              items: [
                {
                  type: 'select',
                  title: escapeHtml(this.t('noConfig.title')),
                  description: escapeHtml(this.t('noConfig.description').replace('{theme}', this.themeName ?? '')),
                },
              ],
            },
          ],
        },
      ]);
      this.panel = panel;
      return;
    }

    const config = this.config;
    const lang = currentLang();
    panel.setTabs(
      config.tabs.map((tab) => ({
        id: tab.id,
        title: resolveText(tab.title, lang, config.texts),
        ...(tab.icon ? { icon: tab.icon } : {}),
        groups: tab.groups.map((group) => {
          const handle = createSettingItems({
            config,
            items: group.items,
            values: this.values,
            lang,
            t: this.t,
            onChange: this.handleChange,
          });
          this.settingItems.push(handle);
          return {
            ...(group.id ? { id: group.id } : {}),
            ...(group.title ? { title: resolveText(group.title, lang, config.texts) } : {}),
            items: handle.items,
          };
        }),
      }))
    );
    this.panel = panel;
  }

  /**
   * 打开面板。不重写 Plugin.openSetting：宿主用 plugin.setting 判断「插件有设置」，
   * 一旦命中就会在设置页里多出一个官方入口，而那个入口只能打开 Setting 生成的扁平面板。
   */
  openPanel(): void {
    void this.refreshTheme(true).finally(() => this.panel?.open());
  }

  private readonly handleChange = (id: string, value: SettingValue) => {
    if (!this.config) return;
    const next = normalizeValues(this.config, { ...this.values, [id]: value });
    if (next[id] === this.values[id]) return;

    this.values = next;
    this.applier.apply(this.config, this.values);
    for (const handle of this.settingItems) handle.update(this.values);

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
    if (this.themeName) this.store[this.themeName] = this.values;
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
