import { allItems } from '../config/parse';
import type { SettingValues, ThemeConfig } from '../config/types';
import type { PaletteExtension } from './types';
import { ENV_THEME_MODE } from '../env';
import { effectiveValue, findItem, forcedValue, isVisible, resolveValue } from './values';

const STYLE_ID = 'theme-settings-vars';

/**
 * 变量重新写入后广播。换种子色只重写这张样式表，任何元素的属性都不变，
 * 依赖「计算样式」的装饰层（如滑块的 thumb）收不到 DOM 变更通知，需要显式信号。
 */
export const VARS_CHANGED_EVENT = 'theme-settings:vars-changed';

/**
 * 值等于默认值时什么都不写，主题的 :root:not([data-rc-x]) 默认分支才成立。
 * 变量走注入的 :root:root <style> 而不是内联样式：内联优先级最高，会压住主题自己的 token。
 */
export class ThemeApplier {
  private attributes = new Map<string, string>();
  private classes = new Set<string>();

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
      for (const item of allItems(config)) {
        const rule = item.apply;
        if (!rule) continue;
        // force 命中时即便控件隐藏，属性仍需反映强制值。
        const forced = forcedValue(item, config, values, env);
        if (forced === undefined && !isVisible(item, config, values, env)) continue;
        const value = forced ?? resolveValue(item, values);
        // 显式选择动态风格时，默认种子也参与计算。
        const schemeFrom = rule.kind === 'palette' ? rule.schemeFrom : undefined;
        const schemeItem = schemeFrom ? findItem(config, schemeFrom) : undefined;
        if (schemeFrom && schemeItem?.type !== 'select') {
          warnings.push(`"${item.id}" 引用的配色风格 "${schemeFrom}" 不是下拉选项`);
          continue;
        }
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
                extension.generate(
                  value,
                  rule,
                  typeof scheme === 'string' ? scheme : undefined,
                  env[ENV_THEME_MODE] === 'dark'
                )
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
    for (const name of this.attributes.keys()) if (!attributes.has(name)) this.root.removeAttribute(name);
    for (const [name, value] of attributes)
      if (this.root.getAttribute(name) !== value) this.root.setAttribute(name, value);
    for (const name of this.classes) if (!classes.has(name)) this.root.classList.remove(name);
    for (const name of classes) if (!this.root.classList.contains(name)) this.root.classList.add(name);
    this.attributes = attributes;
    this.classes = classes;
    this.writeCss(css.join(' '));
    return warnings;
  }

  reset(): void {
    this.apply(null, {});
  }

  private writeCss(css: string): void {
    const text = css ? `:root:root { ${css} }` : '';
    const style = document.getElementById(STYLE_ID);
    if ((style?.textContent ?? '') === text) return;
    if (!text) style?.remove();
    else if (style) style.textContent = text;
    else {
      const node = document.createElement('style');
      node.id = STYLE_ID;
      node.textContent = text;
      document.head.append(node);
    }
    document.dispatchEvent(new CustomEvent(VARS_CHANGED_EVENT));
  }
}
