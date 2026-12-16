import { Plugin } from 'siyuan';
import { ThemeApplier } from '../apply/applier';
import { loadThemeConfig } from '../config/load';
import { readEnv, watchEnv } from '../env';
import { resolveText } from '../config/text';
import type { ThemeConfig } from '../config/types';
import { insertStyle } from '../lifecycle';
import { motionDefaults } from '../features/motion';
import { FeatureManager } from '../features/manager';
import { paletteExtensions, themeFeatures } from '../features/registry';
import { createMessageRow, createSettingRows, type SettingRowsHandle } from '../panel/rows';
import { SettingPanel, type PanelTab } from '../panel/panel';
import { loadStore, saveStore } from '../store';
import { ThemeSession } from './theme-session';
import { currentLang, currentThemeName, watchThemeChange } from './theme-watcher';
import { translate } from './i18n';

export default class ThemeSettingsPlugin extends Plugin {
  private motionStyle?: ReturnType<typeof insertStyle>;
  private session: ThemeSession | null = null;
  private panel: SettingPanel | null = null;
  private settingRows: SettingRowsHandle[] = [];
  private applier = new ThemeApplier(document.documentElement, paletteExtensions);
  private featureManager = new FeatureManager(document.documentElement, themeFeatures);
  private panelConfig: ThemeConfig | null = null;
  private panelWarnings = '';
  private stopThemeWatch?: () => void;
  private stopEnvWatch?: () => void;

  async onload() {
    this.motionStyle = insertStyle('theme-settings-motion', motionDefaults);
    this.panel = new SettingPanel({
      title: this.t('settings.title'),
      searchPlaceholder: this.t('settings.search'),
    });
    this.session = new ThemeSession({
      getThemeName: currentThemeName,
      getEnvValues: readEnv,
      loadStore: () => loadStore(this),
      saveStore: (store) => saveStore(this, store),
      loadConfig: loadThemeConfig,
      apply: (config, values, env) => {
        const warnings = this.applier.apply(config, values, env);
        this.featureManager.sync(config, values, env);
        return [...warnings, ...this.featureManager.currentWarnings];
      },
      changed: () => this.syncPanel(),
    });
    this.stopThemeWatch = watchThemeChange(() => void this.session?.refresh(true));
    this.stopEnvWatch = watchEnv((env) => this.session?.updateEnv(env));
    await this.session.init();
    if (!this.session) return;
    // 入口是顶部图标，不走宿主的插件设置入口（那里只能打开 Setting 生成的扁平面板）。
    this.mountEntry();
    this.addCommand({ langKey: 'commandOpen', callback: () => this.openPanel() });
  }

  async onDataChanged() {
    await this.session?.reload();
  }

  async onunload() {
    this.panel?.destroy();
    this.panel = null;
    this.featureManager.dispose();
    this.motionStyle?.dispose();
    this.motionStyle = undefined;
    this.stopThemeWatch?.();
    this.stopThemeWatch = undefined;
    this.stopEnvWatch?.();
    this.stopEnvWatch = undefined;
    const session = this.session;
    this.session = null;
    this.settingRows = [];
    this.panelConfig = null;
    this.applier.reset();
    await session?.dispose();
  }

  openPanel(): void {
    if (!this.panel || !this.session) return;
    if (!this.panel.isOpen()) {
      this.buildPanel();
      this.panel.open();
    }
    this.session.retryFailures();
  }

  private mountEntry(): void {
    this.addTopBar({
      icon: 'iconTheme',
      title: this.t('settings.title'),
      position: 'right',
      callback: () => this.openPanel(),
    });
  }

  private syncPanel(): void {
    if (!this.session || !this.panel?.isOpen()) return;
    const session = this.session;
    if (this.panelConfig !== session.currentConfig || this.panelWarnings !== session.currentWarnings.join('；')) {
      this.buildPanel();
      this.panel.refresh();
      return;
    }
    for (const rows of this.settingRows) rows.update(session.currentValues, session.currentEnv);
    this.panel.refreshFilter();
  }

  private buildPanel(): void {
    const session = this.session;
    if (!this.panel || !session) return;
    const config = session.currentConfig;
    const warnings = session.currentWarnings;
    this.panelConfig = config;
    this.panelWarnings = warnings.join('；');
    this.settingRows = [];

    if (!config) {
      const items = [
        createMessageRow(
          this.t('noConfig.title'),
          this.t('noConfig.description').replace('{theme}', currentThemeName() ?? '')
        ),
      ];
      if (warnings.length) {
        items.push(
          createMessageRow(this.t('warnings').replace('{count}', String(warnings.length)), this.panelWarnings)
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
          values: session.currentValues,
          env: session.currentEnv,
          lang,
          t: this.t,
          onChange: (id, value) => {
            // 切主题时旧取色浮层可能尚未关闭。
            if (session.currentConfig === config) session.setValue(id, value);
          },
        });
        this.settingRows.push(rows);
        return {
          ...(group.id ? { id: group.id } : {}),
          ...(group.title ? { title: resolveText(group.title, lang, config.texts) } : {}),
          items: rows.elements,
        };
      }),
    }));

    if (warnings.length) {
      const warning = createMessageRow(
        this.t('warnings').replace('{count}', String(warnings.length)),
        this.panelWarnings
      );
      if (tabs[0]) tabs[0] = { ...tabs[0], groups: [{ items: [warning] }, ...tabs[0].groups] };
    }
    this.panel.setTabs(tabs);
  }

  private readonly t = (key: string): string => translate(this.i18n, key);
}
