import { allItems } from '../config/parse';
import type { ConfigItem, SettingValue, SettingValues, ThemeConfig } from '../config/types';
import { m3PaletteCss } from './palette';
import { isVisible, resolveValue } from './values';

const STYLE_ID = 'theme-settings-vars';

/**
 * 值等于默认值时什么都不写，主题的 :root:not([data-theme-x]) 默认分支才成立。
 * 变量走注入的 :root:root <style> 而不是内联样式：内联优先级最高，会压住主题自己的 token。
 */
export class ThemeApplier {
  private attributes = new Set<string>();
  private classes = new Set<string>();
  private variables = new Map<string, string>();
  private palettes: string[] = [];

  constructor(private readonly root: HTMLElement) {}

  apply(config: ThemeConfig, values: SettingValues): void {
    this.reset();

    for (const item of allItems(config)) {
      if (!isVisible(item, config, values)) continue;
      this.applyRule(item, item.apply, resolveValue(item, values));
    }

    this.flushVariables();
  }

  reset(): void {
    for (const name of this.attributes) this.root.removeAttribute(name);
    this.attributes.clear();
    for (const name of this.classes) this.root.classList.remove(name);
    this.classes.clear();
    this.variables.clear();
    this.palettes = [];
    this.flushVariables();
  }

  private applyRule(item: ConfigItem, rule: ConfigItem['apply'], value: SettingValue): void {
    if (value === item.default) return;

    if (rule.kind === 'attribute') {
      const written =
        item.type === 'switch' ? (value === true ? (rule.on ?? 'on') : (rule.off ?? 'off')) : String(value);
      this.root.setAttribute(rule.name, written);
      this.attributes.add(rule.name);
      return;
    }

    if (rule.kind === 'class') {
      if (value === true) {
        this.root.classList.add(rule.name);
        this.classes.add(rule.name);
      }
      return;
    }

    if (rule.kind === 'palette') {
      if (typeof value === 'string') this.palettes.push(m3PaletteCss(value, rule.tones));
      return;
    }

    const written = item.type === 'switch' ? (value === true ? rule.on : rule.off) : String(value);
    if (typeof written !== 'string') return;
    this.variables.set(rule.name, written);
  }

  private flushVariables(): void {
    const css = [...this.variables]
      .map(([name, value]) => `${name}: ${value};`)
      .concat(this.palettes)
      .join(' ');
    let style = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
    if (!css) {
      style?.remove();
      return;
    }
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      document.head.append(style);
    }
    style.textContent = `:root:root { ${css} }`;
  }
}
