import { Plugin } from 'siyuan';
import { ThemeApplier } from '../apply/applier';
import { loadThemeConfig } from '../config/load';
import { resolveText } from '../config/text';
import type { SettingValue } from '../config/types';
import { createMessageRow, createSettingRows, type SettingRowsHandle } from '../panel/rows';
import { SettingPanel, type PanelTab } from '../panel/panel';
import { loadStore, saveStore } from '../store';
import { ThemeSession } from './theme-session';
import { currentLang, currentThemeName, watchThemeChange } from './theme-watcher';
import { translate } from './i18n';

/** 面板内容全部来自主题的 theme-setting.json，插件不认识任何具体开关。 */
export default class ThemeSettingsPlugin extends Plugin {
  private session: ThemeSession | null = null;
  private panel: SettingPanel | null = null;
  private settingRows: SettingRowsHandle[] = [];
  private applier = new ThemeApplier(document.documentElement);
  private stopThemeWatch?: () => void;

  async onload() {
    this.panel = new SettingPanel({
      title: this.t('settings.title'),
      searchPlaceholder: this.t('settings.search'),
    });
    this.session = new ThemeSession({
      getThemeName: currentThemeName,
      loadStore: () => loadStore(this),
      saveStore: (store) => saveStore(this, store),
      loadConfig: loadThemeConfig,
      apply: (config, values) => this.applier.apply(config ?? { tabs: [], texts: {} }, values),
    });
    await this.session.init();
    this.buildPanel();

    this.stopThemeWatch = watchThemeChange(() => void this.refresh());
    // 入口是顶部图标，不走宿主的插件设置入口（那里只能打开 Setting 生成的扁平面板）。
    this.mountEntry();
    this.addCommand({ langKey: 'commandOpen', callback: () => this.openPanel() });
  }

  async onDataChanged() {
    if (!this.session) return;
    await this.session.reload();
    this.buildPanel();
    this.panel?.refresh();
  }

  async onunload() {
    this.panel?.destroy();
    this.panel = null;
    this.stopThemeWatch?.();
    this.stopThemeWatch = undefined;
    await this.session?.dispose();
    this.applier.reset();
  }

  private async refresh(force = false): Promise<void> {
    if (!this.session) return;
    await this.session.refresh(force);
    this.buildPanel();
    this.panel?.refresh();
  }

  openPanel(): void {
    const wasOpen = this.panel?.isOpen() ?? false;
    void this.refresh(true)
      .then(() => {
        if (!wasOpen) this.panel?.open();
      })
      .catch((error) => console.error('theme-settings: 打开面板失败', error));
  }

  private mountEntry(): void {
    this.addTopBar({
      icon: 'iconTheme',
      title: this.t('settings.title'),
      position: 'right',
      callback: () => this.openPanel(),
    });
  }

  private buildPanel(): void {
    if (!this.panel || !this.session) return;
    const config = this.session.currentConfig;
    this.settingRows = [];

    if (!config) {
      const items = [
        createMessageRow(
          this.t('noConfig.title'),
          this.t('noConfig.description').replace('{theme}', currentThemeName() ?? '')
        ),
      ];
      if (this.session.currentWarnings.length) {
        items.push(
          createMessageRow(
            this.t('warnings').replace('{count}', String(this.session.currentWarnings.length)),
            this.session.currentWarnings.join('；')
          )
        );
      }
      this.panel.setTabs([{ id: 'main', title: this.t('settings.title'), groups: [{ items }] }]);
      return;
    }

    const lang = currentLang();
    const tabs: PanelTab[] = config.tabs.map((tab) => ({
      id: tab.id,
      title: resolveText(tab.title, lang, config.texts),
      ...(tab.icon ? { icon: tab.icon } : {}),
      groups: tab.groups.map((group) => {
        const rows = createSettingRows({
          config,
          items: group.items,
          values: this.session!.currentValues,
          lang,
          t: this.t,
          onChange: this.handleChange,
        });
        this.settingRows.push(rows);
        return {
          ...(group.id ? { id: group.id } : {}),
          ...(group.title ? { title: resolveText(group.title, lang, config.texts) } : {}),
          items: rows.elements,
        };
      }),
    }));

    if (this.session.currentWarnings.length) {
      const warning = createMessageRow(
        this.t('warnings').replace('{count}', String(this.session.currentWarnings.length)),
        this.session.currentWarnings.join('；')
      );
      if (tabs[0]) tabs[0] = { ...tabs[0], groups: [{ items: [warning] }, ...tabs[0].groups] };
    }
    this.panel.setTabs(tabs);
  }

  private readonly handleChange = (id: string, value: SettingValue) => {
    if (!this.session?.setValue(id, value)) return;
    for (const rows of this.settingRows) rows.update(this.session.currentValues);
  };

  private readonly t = (key: string): string => translate(this.i18n, key);
}
