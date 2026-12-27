import { toDisposable } from '../../lifecycle';
import type { ThemeFeature } from '../types';
import {
  mountSelect,
  retainSelectStyles,
  SELECT_CHEVRON_ICON,
  type SelectHandle,
  type SelectOption,
  type SelectUpdate,
} from './select';
import {
  HOST_FILTER_SELECTOR,
  createHostSearchEntry,
  isMenuVisible,
  isSearchableHostTrigger,
  type HostSearchEntry,
} from './host-search';

const DEFAULT_SELECTOR = 'select.b3-select';
const MENU_INPUT_SELECTOR = 'input.b3-select[data-menu="true"]';
const NATIVE_CLASS = 'theme-select-native';
const HOST_TRIGGER_ATTR = 'data-theme-select-host';
const HOST_FIELD_CLASS = 'theme-select-host-field';
const OPTION_ATTRIBUTES = [
  'class',
  'disabled',
  'hidden',
  'style',
  'title',
  'aria-label',
  'multiple',
  'size',
  'label',
  'value',
  'selected',
];

interface HostEntry {
  select: HTMLSelectElement;
  handle: SelectHandle;
  observer: MutationObserver;
  events: AbortController;
  sync(): void;
  destroy(): void;
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function readOptions(select: HTMLSelectElement): SelectOption[] {
  const options: SelectOption[] = [];
  const push = (option: HTMLOptionElement, group: string | undefined, inheritedDisabled: boolean) => {
    if (option.hidden) return;
    options.push({
      value: option.value,
      label: normalizeText(option.label) || normalizeText(option.textContent) || option.value,
      ...(group ? { group } : {}),
      ...(option.disabled || inheritedDisabled ? { disabled: true } : {}),
    });
  };
  for (const child of Array.from(select.children)) {
    if (child instanceof HTMLOptGroupElement) {
      if (child.hidden) continue;
      const group = normalizeText(child.label);
      for (const option of Array.from(child.children)) {
        if (option instanceof HTMLOptionElement) push(option, group || undefined, child.disabled);
      }
    } else if (child instanceof HTMLOptionElement) {
      push(child, undefined, false);
    }
  }
  return options;
}

function optionSignature(options: readonly SelectOption[]): string {
  return options
    .map((option) => [option.group ?? '', option.value, option.label, option.disabled ? '1' : '0'].join('\u0001'))
    .join('\u0002');
}

function labelText(label: HTMLLabelElement): string {
  const clone = label.cloneNode(true) as HTMLLabelElement;
  for (const node of clone.querySelectorAll('select, option, optgroup, script, style')) node.remove();
  return normalizeText(clone.textContent);
}

function readAriaLabel(select: HTMLSelectElement): string {
  const explicit = normalizeText(select.getAttribute('aria-label'));
  if (explicit) return explicit;
  const labels = new Set<HTMLLabelElement>();
  if (select.id) {
    try {
      const escaped =
        typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(select.id) : select.id;
      for (const label of document.querySelectorAll<HTMLLabelElement>(`label[for="${escaped}"]`)) labels.add(label);
    } catch {
      // 选择器转义失败时仍尝试包裹 label。
    }
  }
  const wrapping = select.closest('label');
  if (wrapping) labels.add(wrapping);
  const text = Array.from(labels, labelText).filter(Boolean).join(' ');
  return text || normalizeText(select.getAttribute('title'));
}

function hostClasses(select: HTMLSelectElement): string {
  return Array.from(select.classList)
    .filter((name) => name !== 'b3-select' && name !== NATIVE_CLASS)
    .join(' ');
}

function isNativeHidden(select: HTMLSelectElement): boolean {
  return Boolean(select.hidden) || select.classList.contains('fn__none') || select.style.display === 'none';
}

function isEnhanceable(select: HTMLSelectElement, selector: string): boolean {
  if (!select.isConnected && !select.parentElement) return false;
  if (!select.matches(selector)) return false;
  if (select.multiple || select.size > 1) return false;
  if (select.matches('[data-theme-select-skip]')) return false;
  return true;
}

export const selectFeature: ThemeFeature = {
  id: 'select',
  mount({ root, options, disposables }) {
    disposables.add(retainSelectStyles());
    const selector =
      typeof options.selector === 'string' && options.selector.trim() ? options.selector.trim() : DEFAULT_SELECTOR;
    const entries = new Map<HTMLSelectElement, HostEntry>();

    const removeEntry = (select: HTMLSelectElement) => {
      const entry = entries.get(select);
      if (!entry) return;
      entries.delete(select);
      entry.destroy();
    };

    const enhance = (select: HTMLSelectElement) => {
      if (entries.has(select) || !isEnhanceable(select, selector) || !select.parentNode) return;
      const events = new AbortController();
      let handle: SelectHandle;
      let observer: MutationObserver | undefined;
      let destroyed = false;
      const last = {
        options: optionSignature([]),
        value: null as string | null,
        disabled: null as boolean | null,
        hidden: null as boolean | null,
        ariaLabel: null as string | null,
        title: null as string | null,
        className: null as string | null,
      };

      const sync = () => {
        if (destroyed) return;
        if (!select.isConnected || !isEnhanceable(select, selector) || !select.parentNode) {
          removeEntry(select);
          return;
        }
        const patch: SelectUpdate = {};
        const options = readOptions(select);
        const signature = optionSignature(options);
        if (signature !== last.options) {
          last.options = signature;
          patch.options = options;
        }
        if (select.value !== last.value) {
          last.value = select.value;
          patch.value = select.value;
        }
        if (select.disabled !== last.disabled) {
          last.disabled = select.disabled;
          patch.disabled = select.disabled;
        }
        const hidden = isNativeHidden(select);
        if (hidden !== last.hidden) {
          last.hidden = hidden;
          patch.hidden = hidden;
        }
        const ariaLabel = readAriaLabel(select);
        if (ariaLabel !== last.ariaLabel) {
          last.ariaLabel = ariaLabel;
          patch.ariaLabel = ariaLabel;
        }
        const title = select.getAttribute('title') ?? '';
        if (title !== last.title) {
          last.title = title;
          patch.title = title;
        }
        const className = hostClasses(select);
        if (className !== last.className) {
          last.className = className;
          patch.className = className;
        }
        if (Object.keys(patch).length) handle.update(patch);
      };

      const initialOptions = readOptions(select);
      last.options = optionSignature(initialOptions);
      last.value = select.value;
      last.disabled = select.disabled;
      last.hidden = isNativeHidden(select);
      last.ariaLabel = readAriaLabel(select);
      last.title = select.getAttribute('title') ?? '';
      last.className = hostClasses(select);

      handle = mountSelect({
        variant: 'compact',
        value: select.value,
        options: initialOptions,
        disabled: select.disabled,
        hidden: isNativeHidden(select),
        ariaLabel: readAriaLabel(select) || (select.getAttribute('title') ?? ''),
        title: select.getAttribute('title') ?? '',
        className: hostClasses(select),
        onChange(next) {
          if (!select.isConnected) return;
          if (select.value !== next) select.value = next;
          select.dispatchEvent(new Event('input', { bubbles: true }));
          select.dispatchEvent(new Event('change', { bubbles: true }));
          sync();
        },
        onBeforeOpen() {
          sync();
        },
      });
      handle.trigger.setAttribute(HOST_TRIGGER_ATTR, '');

      select.classList.add(NATIVE_CLASS);
      select.after(handle.trigger);

      select.addEventListener('change', sync, { signal: events.signal });
      select.addEventListener('input', sync, { signal: events.signal });
      handle.trigger.addEventListener('pointerenter', sync, { signal: events.signal });
      handle.trigger.addEventListener('focus', sync, { signal: events.signal });

      observer = new MutationObserver(sync);
      observer.observe(select, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: OPTION_ATTRIBUTES,
      });

      const entry: HostEntry = {
        select,
        handle,
        observer,
        events,
        sync,
        destroy() {
          if (destroyed) return;
          destroyed = true;
          observer?.disconnect();
          events.abort();
          handle.destroy();
          handle.trigger.remove();
          select.classList.remove(NATIVE_CLASS);
        },
      };
      entries.set(select, entry);
    };

    let timer: number | undefined;
    const wrappedInputs = new Map<HTMLInputElement, { wrapper: HTMLElement; search?: HostSearchEntry }>();
    let activeSearch: HostSearchEntry | undefined;

    const attachFilter = (filter: HTMLInputElement) => {
      const menu = filter.closest<HTMLElement>('.b3-menu');
      if (!menu || !isMenuVisible(menu)) return;
      const key = menu.dataset.name?.match(/^appearanceFontFamily-(.+)$/)?.[1];
      for (const [input, { search }] of wrappedInputs) {
        if (!search || !input.isConnected) continue;
        if (filter.dataset.type === 'font-family-search') {
          if (input.dataset.type !== 'fontFamilyMenu') continue;
          if (input.getAttribute('aria-expanded') !== 'true' && document.activeElement !== input) continue;
        } else {
          const config = input.closest<HTMLElement>('[data-font-config-key]')?.dataset.fontConfigKey;
          if (!config) continue;
          const matches = key
            ? [config, input.id].some((id) => id === key || id.endsWith(`.${key}`))
            : document.activeElement === input;
          if (!matches) continue;
        }
        // 思源会在两个字段之间复用同一个 #commonMenu，旧字段必须先还原。
        if (activeSearch !== search) activeSearch?.finishQuery();
        activeSearch = search;
        search.attachFilter(filter, menu);
        return;
      }
    };
    const unwrapMenuInput = (input: HTMLInputElement) => {
      const entry = wrappedInputs.get(input);
      if (!entry) return;
      wrappedInputs.delete(input);
      if (input.parentElement === entry.wrapper && input.isConnected) entry.wrapper.before(input);
      if (activeSearch === entry.search) activeSearch = undefined;
      entry.search?.destroy();
      entry.wrapper.remove();
    };
    const wrapMenuInput = (input: HTMLInputElement) => {
      if (wrappedInputs.has(input) || !input.parentNode || input.matches('[data-theme-select-skip]')) return;
      const wrapper = document.createElement('span');
      wrapper.className = HOST_FIELD_CLASS;
      input.before(wrapper);
      wrapper.append(input);
      const arrow = document.createElement('span');
      arrow.className = 'theme-select-trigger__arrow';
      arrow.setAttribute('aria-hidden', 'true');
      arrow.innerHTML = SELECT_CHEVRON_ICON;
      wrapper.append(arrow);
      const search = isSearchableHostTrigger(input) ? createHostSearchEntry(input, wrapper) : undefined;
      wrappedInputs.set(input, { wrapper, search });
    };
    const onFilterFocusIn = (event: FocusEvent) => {
      const target = event.target;
      if (target instanceof HTMLInputElement && target.matches(HOST_FILTER_SELECTOR)) attachFilter(target);
    };
    document.addEventListener('focusin', onFilterFocusIn, true);

    const syncAll = () => {
      timer = undefined;
      for (const [select, entry] of [...entries]) {
        if (
          !select.isConnected ||
          !select.parentNode ||
          !entry.handle.trigger.isConnected ||
          entry.handle.trigger.parentElement !== select.parentElement ||
          entry.handle.trigger.previousElementSibling !== select ||
          !isEnhanceable(select, selector)
        ) {
          removeEntry(select);
        }
      }
      for (const select of root.querySelectorAll<HTMLSelectElement>(selector)) {
        if (isEnhanceable(select, selector)) enhance(select);
      }
      for (const [input, entry] of [...wrappedInputs]) {
        if (
          !input.isConnected ||
          !entry.wrapper.isConnected ||
          input.parentElement !== entry.wrapper ||
          !input.matches(MENU_INPUT_SELECTOR)
        ) {
          unwrapMenuInput(input);
        }
      }
      for (const input of root.querySelectorAll<HTMLInputElement>(MENU_INPUT_SELECTOR)) wrapMenuInput(input);
      // 移动端打开菜单时不会自动聚焦搜索框。
      for (const filter of root.querySelectorAll<HTMLInputElement>(HOST_FILTER_SELECTOR)) attachFilter(filter);
    };
    const scheduleSync = () => {
      if (timer !== undefined) return;
      timer = window.setTimeout(syncAll, 0);
    };

    // 热重载时清理上一轮残留的替换节点，原生 select / input 保留在 DOM 里可立即重新接管。
    for (const wrapper of root.querySelectorAll<HTMLElement>(`.${HOST_FIELD_CLASS}`)) {
      const input = wrapper.querySelector<HTMLInputElement>(`input.b3-select`);
      if (input) wrapper.before(input);
      wrapper.remove();
    }
    for (const orphan of root.querySelectorAll<HTMLElement>(`[${HOST_TRIGGER_ATTR}]`)) orphan.remove();
    for (const orphan of root.querySelectorAll<HTMLSelectElement>(`.${NATIVE_CLASS}`))
      orphan.classList.remove(NATIVE_CLASS);

    const touchSelector = `${selector}, ${MENU_INPUT_SELECTOR}, [${HOST_TRIGGER_ATTR}], .${HOST_FIELD_CLASS}, ${HOST_FILTER_SELECTOR}`;
    const touchesHost = (node: Element) => node.matches(touchSelector) || Boolean(node.querySelector(touchSelector));

    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'childList') {
          for (const node of record.addedNodes) {
            if (node instanceof Element && touchesHost(node)) {
              scheduleSync();
              return;
            }
          }
          for (const node of record.removedNodes) {
            if (node instanceof Element && touchesHost(node)) {
              scheduleSync();
              return;
            }
          }
        }
      }
    });
    observer.observe(root, { subtree: true, childList: true });
    disposables.add(
      toDisposable(() => {
        observer.disconnect();
        document.removeEventListener('focusin', onFilterFocusIn, true);
        if (timer !== undefined) window.clearTimeout(timer);
        for (const select of [...entries.keys()]) removeEntry(select);
        for (const input of [...wrappedInputs.keys()]) unwrapMenuInput(input);
      })
    );

    syncAll();
  },
};
