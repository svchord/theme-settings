import { toDomChanges, watchMutations } from '../../dom-mutation';
import { cancelDomSync, DOM_SYNC_PRIORITY, scheduleDomSync } from '../../dom-sync';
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
  handle: SelectHandle;
  currentSelect(): HTMLSelectElement;
  syncPlacement(forceReposition?: boolean): void;
  rebind(nextSelect: HTMLSelectElement): void;
  destroy(): void;
}

function isForeignFocus(el: Element | null, trigger: HTMLElement): boolean {
  return (
    el instanceof HTMLElement &&
    el !== document.body &&
    el !== document.documentElement &&
    el !== trigger &&
    !trigger.contains(el)
  );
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
    let disposed = false;
    const syncKey = {};

    const scheduleSync = () => {
      if (disposed) return;
      scheduleDomSync(syncKey, DOM_SYNC_PRIORITY.ENHANCE, syncAll);
    };

    const createEntry = (initialSelect: HTMLSelectElement) => {
      let select = initialSelect;
      if (entries.has(select) || !isEnhanceable(select, selector) || !select.parentNode) return;
      const events = new AbortController();
      let selectEvents = new AbortController();
      let handle: SelectHandle;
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
        // 局部回调只同步数据；脱离或失格统一交根级 reconciliation，避免同任务重挂时提前销毁打开中的菜单。
        if (!root.contains(select) || !isEnhanceable(select, selector) || !select.parentNode) {
          scheduleSync();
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

      const bindSelectEvents = () => {
        select.addEventListener('change', sync, { signal: selectEvents.signal });
        select.addEventListener('input', sync, { signal: selectEvents.signal });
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

      bindSelectEvents();
      handle.trigger.addEventListener('pointerenter', sync, { signal: events.signal });
      handle.trigger.addEventListener('focus', sync, { signal: events.signal });

      const observer = watchMutations({
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: OPTION_ATTRIBUTES,
        onRecords: () => sync(),
      });
      observer.observe(select);

      const syncPlacement = (forceReposition = false): void => {
        if (destroyed) return;
        const activeBefore = document.activeElement;
        const menuOpen = handle.element !== null;
        const needsMove =
          handle.trigger.parentElement !== select.parentElement || select.nextElementSibling !== handle.trigger;
        if (needsMove) select.after(handle.trigger);
        if (isForeignFocus(activeBefore, handle.trigger)) {
          if (menuOpen) handle.close(false);
          return;
        }
        if (menuOpen) {
          if (handle.trigger.isConnected && document.activeElement !== handle.trigger) {
            handle.trigger.focus({ preventScroll: true });
          }
          if (needsMove || forceReposition || activeBefore !== handle.trigger) handle.reposition();
        } else if (needsMove && activeBefore === handle.trigger && document.activeElement !== handle.trigger) {
          handle.trigger.focus({ preventScroll: true });
        }
      };

      const entry: HostEntry = {
        handle,
        currentSelect: () => select,
        syncPlacement,
        rebind(nextSelect) {
          if (destroyed || nextSelect === select || entries.has(nextSelect)) return;
          const oldSelect = select;
          observer.disconnect();
          selectEvents.abort();
          selectEvents = new AbortController();
          entries.delete(oldSelect);
          oldSelect.classList.remove(NATIVE_CLASS);
          select = nextSelect;
          entries.set(select, entry);
          select.classList.add(NATIVE_CLASS);
          bindSelectEvents();
          observer.observe(select);
          last.value = null;
          sync();
          syncPlacement(true);
        },
        destroy() {
          if (destroyed) return;
          destroyed = true;
          observer.dispose();
          events.abort();
          selectEvents.abort();
          handle.destroy();
          handle.trigger.remove();
          select.classList.remove(NATIVE_CLASS);
        },
      };
      entries.set(select, entry);
    };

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
        // 思源会在两个字段之间复用同一个 #commonMenu，旧字段必须先还原；同项判重交给 HostSearchEntry 内部 filter/menu。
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
      if (disposed) return;
      const candidates = Array.from(root.querySelectorAll<HTMLSelectElement>(selector)).filter(
        (select) => isEnhanceable(select, selector) && Boolean(select.parentNode)
      );
      // 非空 id 只索引一次；重复 id 记为 null 表示歧义，不参与替代绑定。
      const byId = new Map<string, HTMLSelectElement | null>();
      for (const candidate of candidates) {
        if (!candidate.id) continue;
        byId.set(candidate.id, byId.has(candidate.id) ? null : candidate);
      }
      for (const [key, entry] of [...entries]) {
        const current = entry.currentSelect();
        if (root.contains(current) && current.parentNode && isEnhanceable(current, selector)) {
          if (!current.classList.contains(NATIVE_CLASS)) current.classList.add(NATIVE_CLASS);
          entry.syncPlacement();
          continue;
        }
        if (!current.isConnected && current.id) {
          const replacement = byId.get(current.id);
          if (replacement && !entries.has(replacement)) {
            entry.rebind(replacement);
            continue;
          }
        }
        entries.delete(key);
        entry.destroy();
      }
      for (const select of candidates) {
        if (!entries.has(select)) createEntry(select);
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

    // 热重载时清理上一轮残留的替换节点，原生 select / input 保留在 DOM 里可立即重新接管。
    for (const wrapper of root.querySelectorAll<HTMLElement>(`.${HOST_FIELD_CLASS}`)) {
      const input = wrapper.querySelector<HTMLInputElement>(`input.b3-select`);
      if (input) wrapper.before(input);
      wrapper.remove();
    }
    for (const orphan of root.querySelectorAll<HTMLElement>(`[${HOST_TRIGGER_ATTR}]`)) orphan.remove();
    for (const orphan of root.querySelectorAll<HTMLSelectElement>(`.${NATIVE_CLASS}`))
      orphan.classList.remove(NATIVE_CLASS);

    const addedSelector = `${selector}, ${MENU_INPUT_SELECTOR}, ${HOST_FILTER_SELECTOR}`;
    const removedSelector = `${addedSelector}, [${HOST_TRIGGER_ATTR}], .${HOST_FIELD_CLASS}`;
    const touches = (node: Element, query: string) => node.matches(query) || Boolean(node.querySelector(query));

    const watch = watchMutations({
      subtree: true,
      childList: true,
      onRecords(records) {
        const changes = toDomChanges(records);
        for (const node of changes.added) {
          if (touches(node, addedSelector)) {
            scheduleSync();
            return;
          }
        }
        for (const node of changes.removed) {
          if (!touches(node, removedSelector)) continue;
          // 自己移动 trigger 时旧位置产生 removed 记录，但 trigger 仍紧跟所属 select，无需重扫。
          const prev = node.previousElementSibling;
          if (
            node.hasAttribute(HOST_TRIGGER_ATTR) &&
            prev instanceof HTMLSelectElement &&
            entries.get(prev)?.handle.trigger === node
          ) {
            continue;
          }
          scheduleSync();
          return;
        }
        // 普通节点插进 select 与 trigger 之间会破坏相邻关系；已紧邻时不因无关父级 childList 重扫。
        if (changes.parents.length) {
          const parentSet = new Set(changes.parents);
          for (const [select, entry] of entries) {
            const parent = select.parentElement;
            if (!parent || !parentSet.has(parent)) continue;
            if (entry.handle.trigger.parentElement === parent && select.nextElementSibling === entry.handle.trigger)
              continue;
            scheduleSync();
            return;
          }
        }
      },
    });
    watch.observe(root);
    disposables.add(
      toDisposable(() => {
        disposed = true;
        cancelDomSync(syncKey);
        watch.dispose();
        document.removeEventListener('focusin', onFilterFocusIn, true);
        for (const [key, entry] of [...entries]) {
          entries.delete(key);
          entry.destroy();
        }
        for (const input of [...wrappedInputs.keys()]) unwrapMenuInput(input);
      })
    );

    syncAll();
  },
};
