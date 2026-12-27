import { findItem, itemIndex } from '../config/items';
import type { ConfigItem, SettingValue, SettingValues, ThemeConfig } from '../config/types';
import { resolveText } from '../config/text';
import {
  disabledReason,
  effectiveValue,
  forcedValue,
  isM3DesignLanguage,
  isVisible,
  resolveValue,
} from '../apply/values';
import { openColorPicker, type ColorPickerSchemePicker } from './color-panel';
import { pickerFor, disposePicker } from './picker-popup';
import { openSwatchColorPicker } from './swatch-color';
import { mountSelect } from '../features/select';

export interface SettingRowsOptions {
  config: ThemeConfig;
  items: ConfigItem[];
  values: SettingValues;
  /** 只读运行时环境值（env.*）。 */
  env: SettingValues;
  lang: string;
  t: (key: string) => string;
  onChange: (id: string, value: SettingValue) => void;
}

export interface SettingRowsHandle {
  elements: HTMLElement[];
  update(values: SettingValues, env?: SettingValues): void;
  destroy?(): void;
}

interface CreatedControl {
  element: HTMLElement;
  control: HTMLInputElement | HTMLSelectElement | null;
  sync?: (value: SettingValue) => void;
  /** 没有原生控件可禁用的类型（颜色块、自建 select）自己处理禁用。 */
  setDisabled?: (disabled: boolean) => void;
  destroy?(): void;
}

interface LiveRow extends Omit<CreatedControl, 'element'> {
  item: ConfigItem;
  row: HTMLElement;
  hint: HTMLElement;
}

export function createSettingRows(options: SettingRowsOptions): SettingRowsHandle {
  const live: LiveRow[] = [];
  let currentValues = options.values;
  let currentEnv = options.env;
  const readContext = () => ({ values: currentValues, env: currentEnv });
  const embeddedIds = itemIndex(options.config).embedded;
  const elements = options.items
    .filter((item) => !embeddedIds.has(item.id))
    .map((item) => {
      const { element, ...created } = createControl(item, options, readContext);
      const { row, hint } = buildRow(item, element, options);
      live.push({ item, row, hint, ...created });
      return row;
    });

  const update = (values: SettingValues, env?: SettingValues) => {
    /* session 每次写值都换新的 values 对象，弹窗点击回调必须读最新引用，不能只用构造时的 options.values。 */
    currentValues = values;
    if (env) currentEnv = env;
    for (const entry of live) {
      const forced = forcedValue(entry.item, options.config, values, currentEnv);
      const value = forced ?? resolveValue(entry.item, values);
      if (entry.control) {
        if (entry.control instanceof HTMLInputElement && entry.control.type === 'checkbox') {
          entry.control.checked = value === true;
        } else {
          entry.control.value = String(value);
        }
      }
      entry.sync?.(value);
      const visible = isVisible(entry.item, options.config, values, currentEnv);
      entry.row.classList.toggle('fn__none', !visible);

      // 内嵌风格时仍需通过种子行打开浮层来解除锁定。
      const rule = entry.item.apply;
      const embeddedScheme = rule?.kind === 'palette' && !!rule.schemeFrom && embeddedIds.has(rule.schemeFrom);
      const match =
        visible && !embeddedScheme ? disabledReason(entry.item, options.config, values, currentEnv) : undefined;
      const disabled = !embeddedScheme && (match !== undefined || forced !== undefined);
      if (entry.control) entry.control.disabled = disabled;
      entry.setDisabled?.(disabled || !visible);
      entry.row.classList.toggle('config-item--disabled', disabled);
      const reason = resolveText(match, options.lang, options.config.texts);
      if (entry.hint.textContent !== reason) entry.hint.textContent = reason;
      entry.hint.classList.toggle('fn__none', !reason);
    }
  };

  update(options.values);
  let destroyed = false;
  return {
    elements,
    update,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      for (const entry of live) entry.destroy?.();
    },
  };
}

/** 非配置项的提示行：无控件，只显示标题和说明。 */
export function createMessageRow(title: string, description = ''): HTMLElement {
  return rowBody(title, description).row;
}

export function createWarningRow() {
  const { row, name, main } = rowBody('', '');
  const detail = document.createElement('div');
  detail.className = 'b3-label__text theme-settings-message';
  main.append(detail);
  return {
    row,
    update(title: string, description: string) {
      row.classList.toggle('fn__none', !description);
      const heading = description ? title : '';
      if (name.textContent !== heading) name.textContent = heading;
      if (detail.textContent !== description) detail.textContent = description;
    },
  };
}

function rowBody(title: string, description: string, type?: ConfigItem['type']) {
  const row = document.createElement(type === 'switch' ? 'label' : 'div');
  row.className = 'fn__flex b3-label config-item';
  const main = document.createElement('div');
  main.className = 'fn__flex-1 config-item__main';
  const name = document.createElement('div');
  name.className = 'config-name';
  name.textContent = title;
  main.append(name);
  if (description) {
    const desc = document.createElement('div');
    desc.className = type ? 'b3-label__text' : 'b3-label__text theme-settings-message';
    desc.textContent = description;
    main.append(desc);
  }
  const space = document.createElement('span');
  space.className = 'fn__space';
  row.append(main, space);
  return { row, main, name };
}

interface RowContext {
  values: SettingValues;
  env: SettingValues;
}

function createControl(item: ConfigItem, options: SettingRowsOptions, readContext: () => RowContext): CreatedControl {
  if (item.type === 'switch') {
    const input = createSwitch(item, options);
    return { element: input, control: input };
  }
  if (item.type === 'color') return createColor(item, options, readContext);
  if (!isM3DesignLanguage(options.config, options.values, options.env)) return createNativeSelect(item, options);
  return createSelect(item, options);
}

function createSwitch(item: ConfigItem, options: SettingRowsOptions): HTMLInputElement {
  const input = document.createElement('input');
  input.className = 'b3-switch';
  input.type = 'checkbox';
  input.setAttribute('aria-label', resolveText(item.title, options.lang, options.config.texts));
  input.addEventListener('change', () => options.onChange(item.id, input.checked));
  return input;
}

function createSelect(item: Extract<ConfigItem, { type: 'select' }>, options: SettingRowsOptions): CreatedControl {
  const ariaLabel = resolveText(item.title, options.lang, options.config.texts);
  const selectOptions = item.options.map((option) => {
    const label = resolveText(option.label, options.lang, options.config.texts) || option.value;
    const group = option.group ? resolveText(option.group, options.lang, options.config.texts) : '';
    return { value: option.value, label, ...(group ? { group } : {}) };
  });
  const select = mountSelect({
    variant: 'compact',
    value: '',
    options: selectOptions,
    ariaLabel,
    className: 'fn__size200',
    onChange: (next) => options.onChange(item.id, next),
  });
  return {
    element: select.trigger,
    control: null,
    sync(value) {
      select.update({ value: String(value) });
    },
    setDisabled(disabled) {
      select.update({ disabled });
    },
    destroy() {
      select.destroy();
    },
  };
}

/** 非 M3 设计语言不套用共享 M3 select，交回宿主原生下拉与当前风格的控件样式。 */
function createNativeSelect(
  item: Extract<ConfigItem, { type: 'select' }>,
  options: SettingRowsOptions
): CreatedControl {
  const ariaLabel = resolveText(item.title, options.lang, options.config.texts);
  const select = document.createElement('select');
  select.className = 'b3-select fn__flex-center fn__size200';
  select.setAttribute('data-theme-select-skip', '');
  select.setAttribute('aria-label', ariaLabel);
  let group: HTMLOptGroupElement | null = null;
  let previousGroup: string | null = null;
  for (const option of item.options) {
    const groupLabel = option.group ? resolveText(option.group, options.lang, options.config.texts) : '';
    let parent: HTMLSelectElement | HTMLOptGroupElement = select;
    if (groupLabel) {
      if (!group || previousGroup !== groupLabel) {
        group = document.createElement('optgroup');
        group.label = groupLabel;
        select.append(group);
        previousGroup = groupLabel;
      }
      parent = group;
    } else {
      group = null;
      previousGroup = null;
    }
    const element = document.createElement('option');
    element.value = option.value;
    element.textContent = resolveText(option.label, options.lang, options.config.texts) || option.value;
    parent.append(element);
  }
  select.addEventListener('change', () => options.onChange(item.id, select.value));
  return { element: select, control: select };
}

const PRESET_LABELS: Array<Record<string, string>> = [
  { default: 'Blue', 'zh-CN': '蓝色' },
  { default: 'Purple', 'zh-CN': '紫色' },
  { default: 'Pink', 'zh-CN': '粉色' },
  { default: 'Orange', 'zh-CN': '橙色' },
  { default: 'Green', 'zh-CN': '绿色' },
  { default: 'Red', 'zh-CN': '红色' },
];

function createColor(
  item: Extract<ConfigItem, { type: 'color' }>,
  options: SettingRowsOptions,
  readContext: () => RowContext
): CreatedControl {
  const { config, lang, onChange } = options;
  const wrap = document.createElement('div');
  wrap.className = 'fn__flex theme-settings-color-row';
  const swatch = document.createElement('button');
  swatch.type = 'button';
  swatch.className = 'theme-settings-color';
  const title = resolveText(item.title, lang, config.texts);
  swatch.setAttribute('aria-label', title);
  wrap.append(swatch);

  let current = '';
  const paint = (next: string) => {
    if (next === current) return;
    current = next;
    swatch.style.backgroundColor = next === 'theme' ? 'var(--b3-theme-primary)' : next;
  };
  swatch.addEventListener('click', () => {
    const shared = {
      title,
      value: current,
      defaultValue: item.default,
      anchor: swatch,
      onChange: (next: string) => {
        paint(next);
        onChange(item.id, next);
      },
    };
    const rule = item.apply;
    if (rule.kind === 'variable') {
      const label = (text: Record<string, string>) => resolveText(text, lang, config.texts);
      openSwatchColorPicker({
        ...shared,
        labels: {
          primary:
            item.default === 'theme'
              ? label({ default: 'Theme primary', 'zh-CN': '主题主色' })
              : options.t('settings.reset'),
          custom: label({ default: 'Custom', 'zh-CN': '自定义' }),
          presets: PRESET_LABELS.map(label),
        },
      });
      return;
    }
    const schemeItem = rule.schemeFrom ? findItem(config, rule.schemeFrom) : undefined;
    const readScheme = () => {
      const { values, env } = readContext();
      if (schemeItem?.type !== 'select') return;
      const value = String(effectiveValue(schemeItem, config, values, env));
      const disabled = disabledReason(schemeItem, config, values, env);
      const locked = disabledReason(item, config, values, env);
      return {
        value,
        hidden: !isVisible(schemeItem, config, values, env),
        disabled: disabled !== undefined || forcedValue(schemeItem, config, values, env) !== undefined,
        disabledReason: resolveText(disabled, lang, config.texts),
        locked: locked !== undefined || forcedValue(item, config, values, env) !== undefined,
        lockedReason: resolveText(locked, lang, config.texts),
      };
    };
    let schemePicker: ColorPickerSchemePicker | undefined;
    if (schemeItem?.type === 'select') {
      schemePicker = {
        title: resolveText(schemeItem.title, lang, config.texts),
        options: schemeItem.options.map((option) => ({
          value: option.value,
          label: resolveText(option.label, lang, config.texts),
          ...(option.group ? { group: resolveText(option.group, lang, config.texts) } : {}),
        })),
        onChange: (next) => onChange(schemeItem.id, next),
      };
    }
    openColorPicker({ ...shared, schemePicker, readScheme, t: options.t });
  });

  return {
    element: wrap,
    control: null,
    sync(value) {
      paint(String(value));
      pickerFor(swatch)?.sync(current);
    },
    setDisabled(disabled) {
      swatch.disabled = disabled;
      if (disabled && pickerFor(swatch)) disposePicker();
    },
  };
}

function buildRow(
  item: ConfigItem,
  control: HTMLElement,
  options: SettingRowsOptions
): { row: HTMLElement; hint: HTMLElement } {
  const { row, main } = rowBody(
    resolveText(item.title, options.lang, options.config.texts),
    resolveText(item.description, options.lang, options.config.texts),
    item.type
  );
  const hint = document.createElement('div');
  hint.className = 'b3-label__text config-item__hint fn__none';
  main.append(hint);

  row.append(control);
  return { row, hint };
}
