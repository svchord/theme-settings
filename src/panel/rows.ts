import type { ConfigItem, SettingValue, SettingValues, ThemeConfig } from '../config/types';
import { resolveText } from '../config/text';
import { isHexColor } from '../config/util';
import { isVisible } from '../apply/values';
import { escapeHtml } from './html';

export interface SettingRowsOptions {
  config: ThemeConfig;
  items: ConfigItem[];
  values: SettingValues;
  lang: string;
  t: (key: string) => string;
  onChange: (id: string, value: SettingValue) => void;
}

export interface SettingRowsHandle {
  elements: HTMLElement[];
  update(values: SettingValues): void;
}

interface CreatedControl {
  element: HTMLElement;
  control: HTMLInputElement | HTMLSelectElement | null;
  sync?: (value: SettingValue) => void;
}

interface LiveRow extends CreatedControl {
  item: ConfigItem;
  row: HTMLElement;
}

export function createSettingRows(options: SettingRowsOptions): SettingRowsHandle {
  const live: LiveRow[] = [];
  const elements = options.items.map((item) => {
    const created = createControl(item, options.values, options);
    const row = buildRow(item, created.element, options);
    live.push({ item, row, ...created });
    return row;
  });

  const update = (values: SettingValues) => {
    for (const entry of live) {
      const value = values[entry.item.id] ?? entry.item.default;
      if (entry.control) {
        if (entry.control instanceof HTMLInputElement && entry.control.type === 'checkbox') {
          entry.control.checked = value === true;
        } else {
          entry.control.value = String(value);
        }
      }
      entry.sync?.(value);
      entry.row.classList.toggle('fn__none', !isVisible(entry.item, options.config, values));
    }
  };

  const handle = { elements, update };
  handle.update(options.values);
  return handle;
}

/** 非配置项的提示行：无控件，只显示标题和说明。 */
export function createMessageRow(title: string, description = ''): HTMLElement {
  const row = document.createElement('div');
  row.className = 'fn__flex b3-label config-item';
  const main = document.createElement('div');
  main.className = 'fn__flex-1 config-item__main';
  const name = document.createElement('div');
  name.className = 'config-name';
  name.textContent = title;
  main.append(name);
  if (description) {
    const desc = document.createElement('div');
    desc.className = 'b3-label__text';
    desc.textContent = description;
    main.append(desc);
  }
  const space = document.createElement('span');
  space.className = 'fn__space';
  row.append(main, space);
  return row;
}

function createControl(item: ConfigItem, values: SettingValues, options: SettingRowsOptions): CreatedControl {
  if (item.type === 'switch') {
    const input = createSwitch(item, values, options);
    return { element: input, control: input };
  }
  if (item.type === 'color') return createColor(item, values, options);
  const select = createSelect(item, values, options);
  return { element: select, control: select };
}

function createSwitch(item: ConfigItem, values: SettingValues, options: SettingRowsOptions): HTMLInputElement {
  const input = document.createElement('input');
  input.className = 'b3-switch';
  input.type = 'checkbox';
  input.checked = (values[item.id] ?? item.default) === true;
  input.setAttribute('aria-label', resolveText(item.title, options.lang, options.config.texts));
  input.addEventListener('change', () => options.onChange(item.id, input.checked));
  return input;
}

function createSelect(item: ConfigItem, values: SettingValues, options: SettingRowsOptions): HTMLSelectElement {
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

function createColor(item: ConfigItem, values: SettingValues, options: SettingRowsOptions): CreatedControl {
  const wrap = document.createElement('div');
  wrap.className = 'fn__flex theme-settings-color-row';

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

function buildRow(item: ConfigItem, control: HTMLElement, options: SettingRowsOptions): HTMLElement {
  const row = document.createElement(item.type === 'switch' ? 'label' : 'div');
  row.className = 'fn__flex b3-label config-item';

  const main = document.createElement('div');
  main.className = 'fn__flex-1 config-item__main';

  const name = document.createElement('div');
  name.className = 'config-name';
  name.innerHTML = escapeHtml(resolveText(item.title, options.lang, options.config.texts));
  main.append(name);

  if (item.description) {
    const desc = document.createElement('div');
    desc.className = 'b3-label__text';
    desc.innerHTML = escapeHtml(resolveText(item.description, options.lang, options.config.texts));
    main.append(desc);
  }

  const space = document.createElement('span');
  space.className = 'fn__space';

  row.append(main, space, control);
  return row;
}
