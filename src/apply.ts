import { m3PaletteCss } from './palette';
import { allItems, isHexColor } from './theme-config';
import type { ApplyRule, ConfigItem, SettingValue, SettingValues, ThemeConfig } from './theme-config';

const STYLE_ID = 'theme-settings-vars';

/**
 * 值等于默认值时什么都不写，主题的 :root:not([data-theme-x]) 默认分支才成立。
 * 变量走注入的 :root:root <style> 而不是内联样式：内联优先级最高，会压住主题自己的 token。
 */
export class ThemeApplier {
  private attributes = new Set<string>();
  private classes = new Set<string>();
  private variables = new Map<string, string>();
  /** palette 目标的声明串；与 variables 一起写进同一个 <style>。 */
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

  /** 卸载或切换主题时清干净，避免上一套主题的属性残留。 */
  reset(): void {
    for (const name of this.attributes) this.root.removeAttribute(name);
    this.attributes.clear();
    for (const name of this.classes) this.root.classList.remove(name);
    this.classes.clear();
    this.variables.clear();
    this.palettes = [];
    this.flushVariables();
  }

  private applyRule(item: ConfigItem, rule: ApplyRule, value: SettingValue): void {
    // 统一约定：默认值 = 不写属性，主题侧用 :root:not([data-rc-x]) 表达默认分支。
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
    // switch 用 variable 目标时，parse 阶段已强制要求 on/off 都存在；这里只兜类型。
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

export function resolveValue(item: ConfigItem, values: SettingValues): SettingValue {
  const value = values[item.id];
  if (item.type === 'switch') return typeof value === 'boolean' ? value : item.default;
  if (typeof value !== 'string') return item.default;
  // color 没有 options，取值合法性用同一套 hex 规则；否则会一路落到下面的兜底。
  if (item.type === 'color') return isHexColor(value) ? value : item.default;
  return item.options?.some((option) => option.value === value) ? value : item.default;
}

/** 依赖判定：所有 showWhen 键都命中才算可见；数组表示「命中其一」。 */
export function isVisible(item: ConfigItem, config: ThemeConfig, values: SettingValues): boolean {
  if (!item.showWhen) return true;
  for (const [depId, expected] of Object.entries(item.showWhen)) {
    const dependency = findItem(config, depId);
    if (!dependency) return false;
    const actual = resolveValue(dependency, values);
    const allowed = Array.isArray(expected) ? expected : [expected];
    if (!allowed.includes(actual)) return false;
  }
  return true;
}

export function findItem(config: ThemeConfig, id: string): ConfigItem | undefined {
  return allItems(config).find((item) => item.id === id);
}
