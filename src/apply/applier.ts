import { allItems } from '../config/parse';
import type { ApplyRule, ConfigItem, SettingValue, SettingValues, ThemeConfig } from '../config/types';
import type { PaletteExtension } from './types';
import { effectiveValue, forcedValue, isVisible } from './values';

const STYLE_ID = 'theme-settings-vars';

/**
 * 变量重新写入后广播。换种子色只重写这张样式表，任何元素的属性都不变，
 * 依赖「计算样式」的装饰层（如滑块的 thumb）收不到 DOM 变更通知，需要显式信号。
 */
export const VARS_CHANGED_EVENT = 'theme-settings:vars-changed';

/**
 * 值等于默认值时什么都不写，主题的 :root:not([data-theme-x]) 默认分支才成立。
 * 变量走注入的 :root:root <style> 而不是内联样式：内联优先级最高，会压住主题自己的 token。
 */
export class ThemeApplier {
  private attributes = new Set<string>();
  private classes = new Set<string>();
  private variables = new Map<string, string>();
  private palettes: string[] = [];

  constructor(
    private readonly root: HTMLElement,
    private readonly paletteExtensions: ReadonlyMap<string, PaletteExtension> = new Map()
  ) {}

  apply(config: ThemeConfig, values: SettingValues, env: SettingValues = {}): string[] {
    this.reset();
    const warnings: string[] = [];

    for (const item of allItems(config)) {
      if (!item.apply) continue;
      /* 隐藏的项不写属性——除非 force 命中：那种情况下「隐藏」只是为了不让用户改，
         实际生效的值仍必须落到属性上（比如顶栏融合关闭时把 tabStyle 钉成 classic）。 */
      const forced = forcedValue(item, config, values, env);
      if (!isVisible(item, config, values, env) && forced === undefined) continue;
      const warning = this.applyRule(item, item.apply, effectiveValue(item, config, values, env));
      if (warning) warnings.push(warning);
    }

    this.flushVariables();
    return warnings;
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

  private applyRule(item: ConfigItem, rule: ApplyRule, value: SettingValue): string | undefined {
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
      if (typeof value !== 'string') return;
      const generator = rule.generator ?? '';
      const extension = this.paletteExtensions.get(generator);
      if (!extension) return `"${item.id}" 使用未知的调色板生成器 "${generator}"`;
      this.palettes.push(extension.generate(value, rule));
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
      document.dispatchEvent(new CustomEvent(VARS_CHANGED_EVENT));
      return;
    }
    if (!style) {
      style = document.createElement('style');
      style.id = STYLE_ID;
      document.head.append(style);
    }
    style.textContent = `:root:root { ${css} }`;
    document.dispatchEvent(new CustomEvent(VARS_CHANGED_EVENT));
  }
}
