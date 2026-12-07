import { Plugin } from 'siyuan';
import { ThemeApplier } from '../apply/applier';
import { loadThemeConfig } from '../config/load';
import { readEnv, watchEnv } from '../env';
import { mergeConfigs } from '../config/merge';
import { resolveText } from '../config/text';
import type { SettingValue } from '../config/types';
import { FeatureManager, mergeFeatureSettings } from '../features/manager';
import { paletteExtensions, themeFeatures } from '../features/registry';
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
  private applier = new ThemeApplier(document.documentElement, paletteExtensions);
  private featureManager = new FeatureManager(document.documentElement, themeFeatures);
  private featureWarnings: string[] = [];
  private stopThemeWatch?: () => void;
  private stopEnvWatch?: () => void;

  async onload() {
    this.panel = new SettingPanel({
      title: this.t('settings.title'),
      searchPlaceholder: this.t('settings.search'),
    });
    this.session = new ThemeSession({
      getThemeName: currentThemeName,
      getEnvValues: readEnv,
      loadStore: () => loadStore(this),
      saveStore: (store) => saveStore(this, store),
      loadConfig: async (themeName) => {
        const result = await loadThemeConfig(themeName);
        /* 先叠内置配置再合并 feature 设置：主题没有 theme-setting.json 时
         * 内置功能也要能渲染，否则插件在别的主题下等于不存在。 */
        const merged = mergeConfigs(result.config);
        const placed = mergeFeatureSettings(merged, themeFeatures);
        return {
          config: placed.config,
          warnings: [...result.warnings, ...placed.warnings],
        };
      },
      apply: (config, values, env) => this.applier.apply(config ?? { tabs: [], texts: {} }, values, env),
    });
    await this.session.init();
    this.syncFeatures();
    this.buildPanel();

    this.stopThemeWatch = watchThemeChange(() => void this.refresh());
    /* 宿主切「顶栏融合」只改 body class，不重载页面：环境一变就重算，
       否则面板上的开关和实际生效的样式会对不上。 */
    this.stopEnvWatch = watchEnv(() => void this.refresh());
    // 入口是顶部图标，不走宿主的插件设置入口（那里只能打开 Setting 生成的扁平面板）。
    this.mountEntry();
    this.addCommand({ langKey: 'commandOpen', callback: () => this.openPanel() });
  }

  async onDataChanged() {
    if (!this.session) return;
    await this.session.reload();
    this.syncFeatures();
    this.buildPanel();
    this.panel?.refresh();
  }

  async onunload() {
    this.panel?.destroy();
    this.panel = null;
    this.featureManager.dispose();
    this.stopThemeWatch?.();
    this.stopThemeWatch = undefined;
    this.stopEnvWatch?.();
    this.stopEnvWatch = undefined;
    await this.session?.dispose();
    this.applier.reset();
  }

  private async refresh(force = false): Promise<void> {
    if (!this.session) return;
    await this.session.refresh(force);
    this.syncFeatures();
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

  private syncFeatures(): void {
    this.featureManager.sync(
      this.session?.currentConfig ?? null,
      () => this.session?.currentValues ?? {},
      () => this.session?.currentEnv ?? {}
    );
    this.featureWarnings = [...this.featureManager.currentWarnings];
  }

  private allWarnings(): string[] {
    return [...(this.session?.currentWarnings ?? []), ...this.featureWarnings];
  }

  private buildPanel(): void {
    if (!this.panel || !this.session) return;
    const config = this.session.currentConfig;
    const warnings = this.allWarnings();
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
          createMessageRow(this.t('warnings').replace('{count}', String(warnings.length)), warnings.join('；'))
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
          env: this.session!.currentEnv,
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

    if (warnings.length) {
      const warning = createMessageRow(
        this.t('warnings').replace('{count}', String(warnings.length)),
        warnings.join('；')
      );
      if (tabs[0]) tabs[0] = { ...tabs[0], groups: [{ items: [warning] }, ...tabs[0].groups] };
    }
    this.panel.setTabs(tabs);
  }

  private readonly handleChange = (id: string, value: SettingValue) => {
    if (!this.session?.setValue(id, value)) return;
    for (const rows of this.settingRows) rows.update(this.session.currentValues, this.session.currentEnv);
    /* 设置项变了要重算 feature 的 when 条件：否则切走风格后水波纹、滑块增强
     * 这些 feature 仍然挂着，视觉上不会回到初始样式。 */
    this.syncFeatures();
  };

  private readonly t = (key: string): string => translate(this.i18n, key);
}
