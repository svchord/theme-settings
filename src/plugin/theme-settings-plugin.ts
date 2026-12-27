import { Plugin } from 'siyuan';
import { ThemeApplier } from '../apply/applier';
import { loadThemeConfig } from '../config/load';
import { readEnv, watchEnv } from '../env';
import { resolveText } from '../config/text';
import type { ThemeConfig } from '../config/types';
import { insertStyle } from '../lifecycle';
import { motionDefaults } from '../features/motion';
import { FeatureManager } from '../features/manager';
import { designLanguage } from '../apply/values';
import { paletteExtensions, featureRegistry } from '../features/registry';
import { createMessageRow, createSettingRows, createWarningRow, type SettingRowsHandle } from '../panel/rows';
import { SettingPanel, type PanelGroup, type PanelTab } from '../panel/panel';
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
  private featureManager = new FeatureManager(document.documentElement, featureRegistry);
  private panelConfig: ThemeConfig | null = null;
  private panelDesignLanguage: string | null = null;
  private panelLoading = false;
  private stopThemeWatch?: () => void;
  private stopEnvWatch?: () => void;
  private readonly events = new AbortController();

  async onload() {
    this.motionStyle = insertStyle('theme-settings-motion', motionDefaults);
    this.panel = new SettingPanel({
      title: this.t('settings.title'),
      searchPlaceholder: this.t('settings.search'),
      onClose: () => {
        this.disposeSettingRows();
        this.panelConfig = null;
        this.panelDesignLanguage = null;
        void this.session?.flush();
      },
    });
    const session = new ThemeSession({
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
    this.session = session;
    // 普通窗口退出时宿主不会调用插件的 onunload。
    const { signal } = this.events;
    window.addEventListener('pagehide', () => void session.flush(), { signal });
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) void session.flush();
      },
      { signal }
    );
    this.stopThemeWatch = watchThemeChange(() => void session.refresh());
    this.stopEnvWatch = watchEnv((env) => session.updateEnv(env));
    /* 入口先挂载，首次配置请求慢或超时都不能让设置入口消失。 */
    this.mountEntry();
    this.addCommand({ langKey: 'commandOpen', callback: () => this.openPanel() });
    await session.reload();
  }

  async onDataChanged() {
    await this.session?.reload();
  }

  async onunload() {
    const session = this.session;
    try {
      this.events.abort();
      this.session = null;
      this.panel?.destroy();
      this.panel = null;
      this.featureManager.dispose();
      this.motionStyle?.dispose();
      this.motionStyle = undefined;
      this.stopThemeWatch?.();
      this.stopThemeWatch = undefined;
      this.stopEnvWatch?.();
      this.stopEnvWatch = undefined;
      this.disposeSettingRows();
      this.panelConfig = null;
      this.panelDesignLanguage = null;
      this.applier.reset();
    } finally {
      await session?.dispose();
    }
  }

  openPanel(): void {
    if (!this.panel || !this.session) return;
    if (!this.panel.isOpen()) {
      this.buildPanel();
      this.panel.open();
    }
    this.session.onPanelOpen();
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
    const config = session.currentConfig;
    const language = config ? designLanguage(config, session.currentValues, session.currentEnv) : null;
    if (
      this.panelConfig !== config ||
      this.panelDesignLanguage !== language ||
      (!config && this.panelLoading !== session.isLoadingConfig)
    ) {
      this.buildPanel();
      this.panel.refresh();
      return;
    }
    for (const rows of this.settingRows) rows.update(session.currentValues, session.currentEnv);
    this.panel.refreshFilter();
  }

  private disposeSettingRows(): void {
    const rows = this.settingRows;
    this.settingRows = [];
    for (const handle of rows) handle.destroy?.();
  }

  private buildPanel(): void {
    const session = this.session;
    if (!this.panel || !session) return;
    this.disposeSettingRows();
    const config = session.currentConfig;
    this.panelConfig = config;
    this.panelDesignLanguage = config ? designLanguage(config, session.currentValues, session.currentEnv) : null;
    this.panelLoading = session.isLoadingConfig;

    // 告警变化时保留当前焦点和取色浮层，让它们接收同一轮的新值。
    const warning = createWarningRow();
    const storage = createWarningRow();
    const update = () => {
      const warnings = session.currentWarnings;
      warning.update(this.t('warnings').replace('{count}', String(warnings.length)), warnings.join('\n'));
      storage.update(this.t('storageError'), session.currentStorageWarning);
    };
    update();
    const elements = [warning.row, storage.row];
    this.settingRows = [{ elements, update }];
    const warningGroup = { items: elements };

    if (!config) {
      const statusRow = session.isLoadingConfig
        ? createMessageRow(this.t('loading'))
        : createMessageRow(this.t('noTheme.title'), this.t('noTheme.description'));
      this.panel.setTabs([
        { id: 'main', title: this.t('settings.title'), groups: [{ items: [statusRow] }, warningGroup] },
      ]);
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

    const themeName = currentThemeName();
    const noticeGroups: PanelGroup[] =
      !session.hasThemeConfig && themeName
        ? [
            {
              items: [
                createMessageRow(
                  this.t('noConfig.title'),
                  this.t('noConfig.description').replace('{theme}', themeName)
                ),
              ],
            },
          ]
        : [];
    tabs[0].groups.unshift(...noticeGroups, warningGroup);
    this.panel.setTabs(tabs);
  }

  private readonly t = (key: string): string => translate(this.i18n, key);
}
