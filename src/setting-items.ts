import type { ConfigItem, SettingValue, SettingValues, ThemeConfig } from './theme-config';
import { isVisible } from './apply';
import { escapeHtml } from './html';
import { allItems, isHexColor, resolveText } from './theme-config';

export interface SettingItem {
  /** switch 的行用 <label> 包，点文字也能切换；其余用 <div>。 */
  type: 'switch' | 'select' | 'color';
  title: string;
  description: string;
  createActionElement?(): HTMLElement;
}

export interface SettingItemsOptions {
  config: ThemeConfig;
  /** 本页签要渲染的配置项；依赖判定仍按整份配置查。 */
  items: ConfigItem[];
  values: SettingValues;
  /** 思源当前界面语言（如 zh-CN），用于解析配置里的 i18n 文案。 */
  lang: string;
  /** 插件自身文案（设置面板的固定字符串）。 */
  t: (key: string) => string;
  onChange: (id: string, value: SettingValue) => void;
}

export interface SettingItemsHandle {
  items: SettingItem[];
  /** 同步控件值与依赖显隐。 */
  update(values: SettingValues): void;
}

interface Created {
  element: HTMLElement;
  /** 承载取值的控件；复合控件只指向其中一个。 */
  control: HTMLInputElement | HTMLSelectElement | null;
  /** 复合控件的其余部分（如色值文本）。 */
  sync?: (value: SettingValue) => void;
}

interface LiveItem extends Created {
  config: ConfigItem;
}

/**
 * 一条配置项对应一条 Setting.addItem。
 * 依赖显隐是唯一改宿主 DOM 的地方：addItem 没有隐藏接口，只能切 fn__none。
 */
export function createSettingItems(options: SettingItemsOptions): SettingItemsHandle {
  const live: LiveItem[] = [];
  const rows = new Map<string, HTMLElement>();
  let current = { ...options.values };

  const items: SettingItem[] = options.items.map((item) => ({
    type: item.type,
    title: escapeHtml(resolveText(item.title, options.lang, options.config.texts)),
    description: escapeHtml(item.description ? resolveText(item.description, options.lang, options.config.texts) : ''),
    createActionElement: () => {
      const created = createControl(item, current, options);
      live.push({ config: item, ...created });
      // 依赖显隐要拿到宿主生成的行，只能等控件入 DOM 后反查。
      queueMicrotask(() => {
        const row = created.element.closest('.config-item');
        if (row instanceof HTMLElement) rows.set(item.id, row);
      });
      return created.element;
    },
  }));

  const update = (values: SettingValues) => {
    current = { ...values };
    for (const entry of live) {
      if (!entry.element.isConnected) continue;
      const value = current[entry.config.id] ?? entry.config.default;
      if (entry.control) {
        if (entry.control instanceof HTMLInputElement && entry.control.type === 'checkbox') {
          entry.control.checked = value === true;
        } else {
          entry.control.value = String(value);
        }
      }
      entry.sync?.(value);
    }
    for (const [id, row] of rows) {
      const item = allItems(options.config).find((entry) => entry.id === id);
      if (!item) continue;
      row.classList.toggle('fn__none', !isVisible(item, options.config, current));
    }
  };

  return { items, update };
}

function createControl(item: ConfigItem, values: SettingValues, options: SettingItemsOptions): Created {
  if (item.type === 'switch') {
    const input = createSwitch(item, values, options);
    return { element: input, control: input };
  }
  if (item.type === 'color') return createColor(item, values, options);
  const select = createSelect(item, values, options);
  return { element: select, control: select };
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
  select.className = 'b3-select fn__size200';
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

/**
 * 颜色 = 取色块 + 色值文本 + 重置。
 * 宿主没有颜色控件，外观在 index.css 里用 .theme-settings-color 定义。
 */
function createColor(item: ConfigItem, values: SettingValues, options: SettingItemsOptions): Created {
  const wrap = document.createElement('div');
  wrap.className = 'fn__flex';
  wrap.style.cssText = 'align-items:center;gap:8px';

  const current = String(values[item.id] ?? item.default);

  const swatch = document.createElement('input');
  swatch.type = 'color';
  swatch.className = 'theme-settings-color';
  swatch.value = current;
  swatch.setAttribute('aria-label', resolveText(item.title, options.lang, options.config.texts));
  swatch.addEventListener('change', () => {
    const value = swatch.value.toLowerCase();
    if (isHexColor(value)) options.onChange(item.id, value);
  });

  const hex = document.createElement('code');
  hex.className = 'fn__code';
  hex.textContent = current;

  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'b3-button b3-button--text';
  reset.textContent = options.t('settings.reset');
  reset.addEventListener('click', () => options.onChange(item.id, item.default));

  wrap.append(swatch, hex, reset);

  return {
    element: wrap,
    control: swatch,
    sync: (value) => {
      swatch.value = String(value);
      hex.textContent = String(value);
    },
  };
}
