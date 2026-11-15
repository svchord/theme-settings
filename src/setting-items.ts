import type { ConfigItem, SettingValue, SettingValues, ThemeConfig } from './theme-config';
import { isVisible } from './apply';
import { escapeHtml } from './html';
import { isHexColor, resolveText } from './theme-config';

export interface SettingItem {
  title: string;
  description: string;
  createActionElement?(): HTMLElement;
}

export interface SettingItemsOptions {
  config: ThemeConfig;
  values: SettingValues;
  /** 思源当前界面语言（如 zh-CN），用于解析配置里的 i18n 文案。 */
  lang: string;
  onChange: (id: string, value: SettingValue) => void;
}

export interface SettingItemsHandle {
  items: SettingItem[];
  /** 同步控件值与依赖显隐。 */
  update(values: SettingValues): void;
}

interface LiveItem {
  config: ConfigItem;
  control: HTMLInputElement | HTMLSelectElement;
}

/**
 * 一条配置项对应一条 Setting.addItem。
 * 依赖显隐是唯一改宿主 DOM 的地方：addItem 没有隐藏接口，只能切 fn__none。
 */
export function createSettingItems(options: SettingItemsOptions): SettingItemsHandle {
  const live: LiveItem[] = [];
  const rows = new Map<string, HTMLElement>();
  let current = { ...options.values };

  const items: SettingItem[] = options.config.items.map((item) => ({
    title: escapeHtml(resolveText(item.title, options.lang, options.config.texts)),
    description: escapeHtml(item.description ? resolveText(item.description, options.lang, options.config.texts) : ''),
    createActionElement: () => {
      const control =
        item.type === 'switch'
          ? createSwitch(item, current, options)
          : item.type === 'color'
            ? createColor(item, current, options)
            : createSelect(item, current, options);
      live.push({ config: item, control });
      // 依赖显隐要拿到宿主生成的行，只能等控件入 DOM 后反查。
      queueMicrotask(() => {
        const row = control.closest('.config-item');
        if (row instanceof HTMLElement) rows.set(item.id, row);
      });
      return control;
    },
  }));

  const update = (values: SettingValues) => {
    current = { ...values };
    for (const entry of live) {
      if (!entry.control.isConnected) continue;
      const value = current[entry.config.id] ?? entry.config.default;
      if (entry.control instanceof HTMLInputElement) entry.control.checked = value === true;
      else entry.control.value = String(value);
    }
    for (const [id, row] of rows) {
      const item = options.config.items.find((entry) => entry.id === id);
      if (!item) continue;
      row.classList.toggle('fn__none', !isVisible(item, options.config, current));
    }
  };

  return { items, update };
}

function createSwitch(item: ConfigItem, values: SettingValues, options: SettingItemsOptions): HTMLInputElement {
  const input = document.createElement('input');
  input.className = 'b3-switch';
  input.type = 'checkbox';
  input.checked = (values[item.id] ?? item.default) === true;
  input.setAttribute('aria-label', resolveText(item.title, options.lang, options.config.texts));
  input.addEventListener('change', () => options.onChange(item.id, input.checked));
  return input;
}

function createSelect(item: ConfigItem, values: SettingValues, options: SettingItemsOptions): HTMLSelectElement {
  const select = document.createElement('select');
  select.className = 'b3-select';
  select.setAttribute('aria-label', resolveText(item.title, options.lang, options.config.texts));
  for (const option of item.options ?? []) {
    const element = document.createElement('option');
    element.value = option.value;
    element.textContent = resolveText(option.label, options.lang, options.config.texts);
    select.append(element);
  }
  select.value = String(values[item.id] ?? item.default);
  select.addEventListener('change', () => options.onChange(item.id, select.value));
  return select;
}
/** 颜色用宿主文本输入框承载：设置页没有原生取色器，type=color 在各端的控件外观不一致。 */
function createColor(item: ConfigItem, values: SettingValues, options: SettingItemsOptions): HTMLInputElement {
  const input = document.createElement('input');
  input.className = 'b3-text-field fn__size200';
  input.type = 'text';
  input.placeholder = '#rrggbb';
  input.spellcheck = false;
  input.value = String(values[item.id] ?? item.default);
  input.setAttribute('aria-label', resolveText(item.title, options.lang, options.config.texts));
  input.addEventListener('change', () => {
    if (!isHexColor(input.value)) {
      input.value = String(values[item.id] ?? item.default);
      return;
    }
    options.onChange(item.id, input.value.toLowerCase());
  });
  return input;
}
