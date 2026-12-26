import { findItem, itemIndex } from '../config/items';
import type { SettingValues, ThemeConfig } from '../config/types';
import type { PaletteExtension } from './types';
import { ENV_THEME_MODE } from '../env';
import { effectiveValue, forcedValue, isVisible, resolveValue } from './values';

const STYLE_ID = 'theme-settings-vars';

/**
 * 变量重新写入后广播。换种子色只重写这张样式表，任何元素的属性都不变，
 * 依赖「计算样式」的装饰层（如滑块的 thumb）收不到 DOM 变更通知，需要显式信号。
 */
export const VARS_CHANGED_EVENT = 'theme-settings:vars-changed';

// 变量通过样式表写入，避免内联优先级压过主题的派生令牌。
export class ThemeApplier {
  private readonly attributes = new Map<string, { before: string | null; written: string }>();
  private readonly classes = new Set<string>();
  private style?: HTMLStyleElement;

  constructor(
    private readonly root: HTMLElement,
    private readonly paletteExtensions: ReadonlyMap<string, PaletteExtension> = new Map()
  ) {}

  apply(config: ThemeConfig | null, values: SettingValues, env: SettingValues = {}): string[] {
    const warnings: string[] = [];
    const attributes = new Map<string, string>();
    const classes = new Set<string>();
    const css: string[] = [];

    if (config) {
      for (const item of itemIndex(config).items) {
        const rule = item.apply;
        if (!rule) continue;
        // force 命中时即便控件隐藏，属性仍需反映强制值。
        const forced = forcedValue(item, config, values, env);
        if (forced === undefined && !isVisible(item, config, values, env)) continue;
        const value = forced ?? resolveValue(item, values);
        // 显式选择动态风格时，默认种子也参与计算。
        const schemeFrom = rule.kind === 'palette' ? rule.schemeFrom : undefined;
        const schemeItem = schemeFrom ? findItem(config, schemeFrom) : undefined;
        if (schemeFrom && schemeItem?.type !== 'select') continue;
        const scheme = schemeItem ? effectiveValue(schemeItem, config, values, env) : undefined;
        if (value === item.default && scheme === schemeItem?.default) continue;
        switch (rule.kind) {
          case 'attribute':
            attributes.set(
              rule.name,
              typeof value === 'string' ? value : value ? (rule.on ?? 'on') : (rule.off ?? 'off')
            );
            break;
          case 'class':
            if (value === true) classes.add(rule.name);
            break;
          case 'palette': {
            const generator = rule.generator;
            const extension = this.paletteExtensions.get(generator);
            if (!extension) warnings.push(`"${item.id}" 使用未知的调色板生成器 "${generator}"`);
            else if (typeof value === 'string') {
              css.push(
                extension.generate(value, rule, {
                  scheme: typeof scheme === 'string' ? scheme : undefined,
                  dark: env[ENV_THEME_MODE] === 'dark',
                })
              );
            }
            break;
          }
          case 'variable': {
            const written = typeof value === 'string' ? value : value ? rule.on : rule.off;
            if (written !== undefined) css.push(`${rule.name}: ${written};`);
            break;
          }
        }
      }
    }

    // 根节点属性也由宿主和功能观察，重置再重写会让没有变化的设置重复触发观察器。
    for (const [name, { before, written }] of this.attributes) {
      if (attributes.has(name)) continue;
      if (this.root.getAttribute(name) === written) {
        if (before === null) this.root.removeAttribute(name);
        else this.root.setAttribute(name, before);
      }
      this.attributes.delete(name);
    }
    for (const [name, value] of attributes) {
      const current = this.root.getAttribute(name);
      const last = this.attributes.get(name);
      const before = last && current === last.written ? last.before : current;
      this.attributes.set(name, { before, written: value });
      if (current !== value) this.root.setAttribute(name, value);
    }
    for (const name of this.classes) {
      if (classes.has(name)) continue;
      this.root.classList.remove(name);
      this.classes.delete(name);
    }
    for (const name of classes) {
      if (this.root.classList.contains(name)) continue;
      this.root.classList.add(name);
      this.classes.add(name);
    }
    this.writeCss(css.join(' '));
    return warnings;
  }

  reset(): void {
    this.apply(null, {});
  }

  private writeCss(css: string): void {
    const text = css ? `:root:root { ${css} }` : '';
    if (!text) {
      if (!this.style) return;
      this.style.remove();
      this.style = undefined;
    } else {
      const style = (this.style ??= document.createElement('style'));
      if (style.isConnected && style.textContent === text) return;
      if (!style.id && !document.getElementById(STYLE_ID)) style.id = STYLE_ID;
      style.textContent = text;
      if (!style.isConnected) document.head.append(style);
    }
    document.dispatchEvent(new CustomEvent(VARS_CHANGED_EVENT));
  }
}
