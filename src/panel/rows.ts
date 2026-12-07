import type { ConfigItem, SettingValue, SettingValues, ThemeConfig } from '../config/types';
import { resolveText } from '../config/text';
import { effectiveValue, isVisible } from '../apply/values';
import { openColorPicker } from './color-panel';
import { escapeHtml } from './html';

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

  let currentEnv = options.env;
  const update = (values: SettingValues, env?: SettingValues) => {
    if (env) currentEnv = env;
    for (const entry of live) {
      /* 显示生效值而不是存储值：force 命中时要看到强制后的结果，
         否则会出现「面板显示 chrome、实际渲染 classic」的错位。 */
      const value = effectiveValue(entry.item, options.config, values, currentEnv);
      if (entry.control) {
        if (entry.control instanceof HTMLInputElement && entry.control.type === 'checkbox') {
          entry.control.checked = value === true;
        } else {
          entry.control.value = String(value);
        }
      }
      entry.sync?.(value);
      entry.row.classList.toggle('fn__none', !isVisible(entry.item, options.config, values, currentEnv));
    }
    let lastVisible: LiveRow | undefined;
    for (const entry of live) {
      if (!entry.row.classList.contains('fn__none')) lastVisible = entry;
    }
    for (const entry of live) {
      entry.row.classList.toggle('config-item--last-visible', entry === lastVisible);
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

  let current = String(values[item.id] ?? item.default);

  const swatch = document.createElement('button');
  swatch.type = 'button';
  swatch.className = 'theme-settings-color';
  swatch.style.backgroundColor = current;
  swatch.setAttribute('aria-label', resolveText(item.title, options.lang, options.config.texts));
  swatch.addEventListener('click', () => {
    openColorPicker({
      title: resolveText(item.title, options.lang, options.config.texts),
      value: current,
      defaultValue: String(item.default),
      anchor: swatch,
      t: options.t,
      onChange: (next) => {
        current = next;
        paint(next);
        options.onChange(item.id, next);
      },
    });
  });

  const paint = (value: string) => {
    swatch.style.backgroundColor = value;
  };

  wrap.append(swatch);

  return {
    element: wrap,
    control: null,
    sync: (value) => {
      current = String(value);
      paint(current);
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
