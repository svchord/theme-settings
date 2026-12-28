import STYLE_TEXT from './select.scss?inline';
import { insertStyle, toDisposable, type IDisposable } from '../../lifecycle';
import { MENU_POPUP_CLOSE_EVENT } from '../menu-popup';
import { clamp, syncLayer } from '../../panel/picker-popup';

export type SelectVariant = 'field' | 'compact';

export interface SelectOption {
  value: string;
  label: string;
  group?: string;
  disabled?: boolean;
}

export interface SelectMenuTheme {
  groupBg?: string;
  selectedBg?: string;
  selectedFg?: string;
}

export interface SelectOptions {
  variant?: SelectVariant;
  label?: string;
  value: string;
  options: readonly SelectOption[];
  onChange(value: string): void;
  disabled?: boolean;
  hidden?: boolean;
  ariaLabel?: string;
  title?: string;
  className?: string;
  id?: string;
  menuId?: string;
  menuTheme?: () => SelectMenuTheme | undefined;
  onBeforeOpen?: () => void;
}

export interface SelectUpdate {
  value?: string;
  options?: readonly SelectOption[];
  disabled?: boolean;
  hidden?: boolean;
  label?: string;
  ariaLabel?: string;
  title?: string;
  className?: string;
  menuTheme?: () => SelectMenuTheme | undefined;
}

export interface SelectHandle {
  readonly trigger: HTMLButtonElement;
  readonly element: HTMLElement | null;
  update(patch: SelectUpdate): void;
  refreshMenuTheme(): void;
  open(focus?: 'selected' | 'first' | 'last'): void;
  close(restoreFocus?: boolean): void;
  reposition(): void;
  destroy(): void;
}

const BASE_TRIGGER_CLASS = 'theme-select-trigger';
const CHECK_ICON =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.55 18 4.2 12.65l1.4-1.4 3.95 3.95 8.85-8.85 1.4 1.4z"/></svg>';
export const SELECT_CHEVRON_ICON =
  '<svg viewBox="6 8.6 12 7.4" fill="currentColor" aria-hidden="true"><path d="M7.4 8.6 12 13.2l4.6-4.6L18 10l-6 6-6-6z"/></svg>';
const FOCUSABLE_SELECTOR =
  'a[href], button:enabled, input:enabled, select:enabled, textarea:enabled, [tabindex]:not([tabindex="-1"])';

let styleRefs = 0;
let styleHandle: IDisposable | null = null;

export function retainSelectStyles(): IDisposable {
  if (!styleHandle) styleHandle = insertStyle('theme-select-style', STYLE_TEXT);
  styleRefs++;
  return toDisposable(() => {
    styleRefs = Math.max(0, styleRefs - 1);
    if (styleRefs > 0) return;
    styleHandle?.dispose();
    styleHandle = null;
  });
}

let selectSequence = 0;

function extraClasses(className: string | undefined): string[] {
  return (className ?? '')
    .split(/\s+/)
    .filter((name) => name && name !== 'b3-select' && name !== 'theme-select-native');
}

/** 独立 select 的 Tab：关闭菜单并把焦点交给触发按钮原 DOM 位置的下一个/上一个可用控件。 */
function moveFocusFromTrigger(trigger: HTMLButtonElement, backward: boolean): void {
  const focusable = Array.from(document.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el === trigger) return true;
    if (el.closest('[inert], [hidden], .fn__none')) return false;
    const style = getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
  const index = focusable.indexOf(trigger);
  if (index < 0) return;
  const next = backward ? focusable[index - 1] : focusable[index + 1];
  (next ?? (backward ? focusable.at(-1) : focusable[0]))?.focus({ preventScroll: true });
}

export function mountSelect(options: SelectOptions): SelectHandle {
  const variant: SelectVariant = options.variant ?? 'compact';
  const uid = ++selectSequence;
  const styleLease = retainSelectStyles();
  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = `${BASE_TRIGGER_CLASS} ${BASE_TRIGGER_CLASS}--${variant}`;
  trigger.setAttribute('role', 'combobox');
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  if (options.id) trigger.id = options.id;
  trigger.dataset.themeSelectTrigger = variant;

  const textWrap = document.createElement('span');
  textWrap.className = 'theme-select-trigger__text';
  let labelEl: HTMLSpanElement | null = null;
  const labelId = `theme-select-label-${uid}`;
  if (variant === 'field' && options.label) {
    labelEl = document.createElement('span');
    labelEl.className = 'theme-select-trigger__label';
    labelEl.id = labelId;
  }
  const valueEl = document.createElement('span');
  valueEl.className = 'theme-select-trigger__value';
  const valueId = `theme-select-value-${uid}`;
  valueEl.id = valueId;
  if (labelEl) textWrap.append(labelEl, valueEl);
  else textWrap.append(valueEl);

  const arrow = document.createElement('span');
  arrow.className = 'theme-select-trigger__arrow';
  arrow.setAttribute('aria-hidden', 'true');
  arrow.innerHTML = SELECT_CHEVRON_ICON;
  trigger.append(textWrap, arrow);

  let state = {
    label: options.label ?? '',
    value: options.value,
    options: [...options.options],
    disabled: Boolean(options.disabled),
    hidden: Boolean(options.hidden),
    ariaLabel: options.ariaLabel ?? '',
    title: options.title ?? '',
    className: options.className ?? '',
    menuTheme: options.menuTheme,
    menuId: options.menuId ?? `theme-select-menu-${uid}`,
    onChange: options.onChange,
    onBeforeOpen: options.onBeforeOpen,
  };
  if (labelEl) labelEl.textContent = state.label;

  const appliedExtra = new Set<string>();
  const syncExtraClasses = () => {
    const next = new Set(extraClasses(state.className));
    for (const name of appliedExtra) if (!next.has(name)) trigger.classList.remove(name);
    for (const name of next) {
      if (!appliedExtra.has(name)) trigger.classList.add(name);
    }
    appliedExtra.clear();
    for (const name of next) appliedExtra.add(name);
  };

  const selectedOption = () =>
    state.options.find((option) => option.value === state.value) ??
    state.options.find((option) => option.value === String(state.value));

  const syncTrigger = () => {
    const label = selectedOption()?.label ?? state.value;
    if (valueEl.textContent !== label) valueEl.textContent = label;
    trigger.title = state.title || (variant === 'field' ? label : '');
    trigger.disabled = state.disabled;
    trigger.hidden = state.hidden;
    if (labelEl) {
      trigger.setAttribute('aria-labelledby', `${labelId} ${valueId}`);
      trigger.removeAttribute('aria-label');
    } else if (state.ariaLabel || state.label) {
      trigger.setAttribute('aria-label', state.ariaLabel || state.label);
      trigger.removeAttribute('aria-labelledby');
    } else {
      trigger.setAttribute('aria-label', label);
      trigger.removeAttribute('aria-labelledby');
    }
    syncExtraClasses();
  };

  let menu: HTMLElement | null = null;
  let openCount = 0;
  let menuGuard: AbortController | null = null;
  let menuItems: HTMLButtonElement[] = [];
  let activeItem: HTMLButtonElement | null = null;
  let keyboardActive = false;

  const enabledItems = () => menuItems.filter((item) => !item.disabled);

  // 只滚动菜单自身 scrollTop：菜单 portal 在 body 下，滚祖先会把宿主设置弹窗带着一起滚。
  const scrollItemIntoView = (item: HTMLButtonElement) => {
    if (!menu) return;
    const top = item.offsetTop;
    const bottom = top + item.offsetHeight;
    const viewBottom = menu.scrollTop + menu.clientHeight;
    if (top < menu.scrollTop) menu.scrollTop = top;
    else if (bottom > viewBottom) menu.scrollTop = bottom - menu.clientHeight;
  };

  const setActive = (item: HTMLButtonElement | null, viaKeyboard: boolean, scroll = true) => {
    activeItem = item;
    keyboardActive = viaKeyboard;
    for (const button of menuItems) {
      button.classList.toggle('theme-select-menu__item--active', viaKeyboard && button === item);
    }
    if (menu && item) trigger.setAttribute('aria-activedescendant', item.id);
    else trigger.removeAttribute('aria-activedescendant');
    if (scroll && item && menu) scrollItemIntoView(item);
  };

  const positionMenu = () => {
    if (!menu) return;
    const menuElement = menu;
    const rect = trigger.getBoundingClientRect();
    const margin = 8;
    const gap = 4;
    const width = Math.min(Math.max(160, Math.round(rect.width)), Math.max(160, window.innerWidth - margin * 2));
    const widthValue = `${width}px`;
    if (menuElement.style.width !== widthValue) menuElement.style.width = widthValue;
    // 先集中写完宽度再一次性读布局，避免读写交错触发多次强制同步布局。
    const scrollHeight = menuElement.scrollHeight;
    const clientHeight = menuElement.clientHeight;
    const menuRect = menuElement.getBoundingClientRect();
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openAbove = menuRect.height > spaceBelow && spaceAbove > spaceBelow;
    const top = clamp(
      openAbove ? rect.top - gap - menuRect.height : rect.bottom + gap,
      margin,
      Math.max(margin, window.innerHeight - menuRect.height - margin)
    );
    const left = clamp(rect.left, margin, Math.max(margin, window.innerWidth - menuRect.width - margin));
    const overflowY = scrollHeight > clientHeight ? 'auto' : '';
    if (menuElement.style.overflowY !== overflowY) menuElement.style.overflowY = overflowY;
    const topValue = `${Math.round(top)}px`;
    const leftValue = `${Math.round(left)}px`;
    const origin = openAbove ? 'bottom left' : 'top left';
    if (menuElement.style.top !== topValue) menuElement.style.top = topValue;
    if (menuElement.style.left !== leftValue) menuElement.style.left = leftValue;
    if (menuElement.style.transformOrigin !== origin) menuElement.style.transformOrigin = origin;
  };

  const applyMenuTheme = (element: HTMLElement) => {
    for (const name of ['--ts-select-menu-group-bg', '--ts-select-menu-selected-bg', '--ts-select-menu-selected-fg']) {
      element.style.removeProperty(name);
    }
    const theme = state.menuTheme?.();
    if (!theme) return;
    if (theme.groupBg) element.style.setProperty('--ts-select-menu-group-bg', theme.groupBg);
    if (theme.selectedBg) element.style.setProperty('--ts-select-menu-selected-bg', theme.selectedBg);
    if (theme.selectedFg) element.style.setProperty('--ts-select-menu-selected-fg', theme.selectedFg);
  };

  const close = (restoreFocus = false) => {
    menuGuard?.abort();
    menuGuard = null;
    if (!menu) {
      activeItem = null;
      keyboardActive = false;
      trigger.removeAttribute('aria-activedescendant');
      return;
    }
    const closing = menu;
    const hadFocusInside = closing.contains(document.activeElement);
    menu = null;
    menuItems = [];
    activeItem = null;
    keyboardActive = false;
    const remove = () => closing.remove();
    const event = new CustomEvent(MENU_POPUP_CLOSE_EVENT, {
      bubbles: true,
      cancelable: true,
      detail: { close: remove },
    });
    if (closing.dispatchEvent(event)) remove();
    trigger.removeAttribute('aria-controls');
    trigger.removeAttribute('aria-activedescendant');
    trigger.setAttribute('aria-expanded', 'false');
    if ((restoreFocus || hadFocusInside) && trigger.isConnected) trigger.focus({ preventScroll: true });
  };

  const updateMenuSelection = () => {
    for (const item of menuItems) {
      item.setAttribute('aria-selected', String(item.dataset.value === state.value));
      item.classList.toggle('theme-select-menu__item--active', keyboardActive && item === activeItem);
    }
  };

  const open = (focus: 'selected' | 'first' | 'last' = 'selected') => {
    state.onBeforeOpen?.();
    if (!trigger.isConnected || menu || trigger.disabled || trigger.hidden || state.disabled) return;
    if (getComputedStyle(trigger).display === 'none') return;
    // ARIA 1.2 select-only combobox：DOM 焦点留在 trigger，宿主弹窗才不会因焦点落到 portal 菜单而重挂整个 tab。
    if (document.activeElement !== trigger) trigger.focus({ preventScroll: true });

    const menuElement = document.createElement('div');
    menuElement.className = 'theme-select-menu';
    menuElement.id = state.menuId;
    menuElement.setAttribute('role', 'listbox');
    menuElement.dataset.tsPopup = 'menu';
    const menuLabel = state.label || state.ariaLabel || selectedOption()?.label || '';
    if (menuLabel) menuElement.setAttribute('aria-label', menuLabel);
    applyMenuTheme(menuElement);

    const items: HTMLButtonElement[] = [];
    const currentOpen = ++openCount;
    let group: HTMLDivElement | undefined;
    let previousGroup: string | undefined;
    for (const [index, option] of state.options.entries()) {
      if (!group || previousGroup !== option.group) {
        previousGroup = option.group;
        group = document.createElement('div');
        group.className = 'theme-select-menu__group';
        group.setAttribute('role', 'presentation');
        if (option.group) {
          const header = document.createElement('div');
          header.className = 'theme-select-menu__group-label';
          header.setAttribute('role', 'presentation');
          header.textContent = option.group;
          group.append(header);
        }
        menuElement.append(group);
      }
      const item = document.createElement('button');
      item.type = 'button';
      // 退场克隆仍保留子项 id 一段时间，每次 open 用实例 uid + 序号区分，避免 aria-activedescendant 命中克隆项。
      item.id = `theme-select-item-${uid}-${currentOpen}-${index}`;
      item.className = 'theme-select-menu__item';
      item.dataset.value = option.value;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(option.value === state.value));
      item.disabled = Boolean(option.disabled);
      item.tabIndex = -1;
      const check = document.createElement('span');
      check.className = 'theme-select-menu__check';
      check.setAttribute('aria-hidden', 'true');
      check.innerHTML = CHECK_ICON;
      const label = document.createElement('span');
      label.className = 'theme-select-menu__label';
      label.textContent = option.label;
      // 未选中项不占勾选槽；选中时由 CSS 展开 20px 图标 + 8px 间距。
      item.append(check, label);
      item.addEventListener('pointerenter', () => {
        if (!item.disabled) setActive(item, false, false);
      });
      item.addEventListener('click', () => {
        if (item.disabled) return;
        close(true);
        if (option.value !== state.value) {
          state.value = option.value;
          syncTrigger();
          state.onChange(option.value);
        }
      });
      group.append(item);
      items.push(item);
    }
    // 阻止 mousedown/pointerdown 默认行为，点击菜单项时焦点不从 trigger 移走。
    const preventItemFocus = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('.theme-select-menu__item')) event.preventDefault();
    };
    menuElement.addEventListener('pointerdown', preventItemFocus);
    menuElement.addEventListener('mousedown', preventItemFocus);

    const margin = 8;
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(Math.max(160, Math.round(rect.width)), Math.max(160, window.innerWidth - margin * 2));
    menuElement.style.left = '0px';
    menuElement.style.top = '0px';
    menuElement.style.width = `${width}px`;
    menuElement.style.visibility = 'hidden';
    document.body.append(menuElement);
    menu = menuElement;
    menuItems = items;
    trigger.setAttribute('aria-expanded', 'true');
    trigger.setAttribute('aria-controls', menuElement.id);
    syncLayer(menuElement);

    const enabled = enabledItems();
    const selected = items.find((item) => item.getAttribute('aria-selected') === 'true' && !item.disabled);
    const initialItem =
      focus === 'last'
        ? (enabled.at(-1) ?? null)
        : focus === 'first'
          ? (enabled[0] ?? null)
          : (selected ?? enabled[0] ?? null);
    setActive(initialItem, false, false);
    positionMenu();
    if (initialItem) scrollItemIntoView(initialItem);
    menuElement.style.visibility = '';

    const guard = new AbortController();
    menuGuard = guard;
    const capture = { capture: true, signal: guard.signal };
    document.addEventListener(
      'pointerdown',
      (event) => {
        const targetNode = event.target;
        if (!(targetNode instanceof Node)) return;
        if (menuElement.contains(targetNode) || trigger.contains(targetNode)) return;
        close(false);
      },
      capture
    );
    document.addEventListener(
      'scroll',
      (event) => {
        if (event.target instanceof Node && menuElement.contains(event.target)) return;
        close(false);
      },
      capture
    );
    window.addEventListener('resize', () => close(false), { signal: guard.signal });
  };

  const moveActive = (delta: number) => {
    const enabled = enabledItems();
    if (!enabled.length) return;
    const current = activeItem ? enabled.indexOf(activeItem) : -1;
    const next = current < 0 ? enabled[0] : enabled[(current + delta + enabled.length) % enabled.length];
    setActive(next ?? null, true);
  };

  const triggerEvents = new AbortController();
  trigger.addEventListener(
    'click',
    () => {
      if (menu) close(false);
      else open('selected');
    },
    { signal: triggerEvents.signal }
  );
  trigger.addEventListener(
    'keydown',
    (event) => {
      if (!menu) {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
          event.preventDefault();
          open(event.key === 'ArrowDown' ? 'selected' : 'last');
        }
        return;
      }
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' ', 'Escape', 'Tab'].includes(event.key)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      switch (event.key) {
        case 'ArrowDown':
          moveActive(1);
          break;
        case 'ArrowUp':
          moveActive(-1);
          break;
        case 'Home':
          setActive(enabledItems()[0] ?? null, true);
          break;
        case 'End':
          setActive(enabledItems().at(-1) ?? null, true);
          break;
        case 'Enter':
        case ' ':
          // 已 preventDefault，原生 button 不会再在 keydown/keyup 派发 click 重开菜单。
          if (activeItem && !activeItem.disabled) activeItem.click();
          break;
        case 'Escape':
          close(true);
          break;
        case 'Tab':
          close(false);
          moveFocusFromTrigger(trigger, event.shiftKey);
          break;
      }
    },
    { signal: triggerEvents.signal }
  );

  const update = (patch: SelectUpdate) => {
    if (patch.options !== undefined) {
      state.options = [...patch.options];
      if (menu) close(false);
    }
    const valueChanged = patch.value !== undefined && patch.value !== state.value;
    if (patch.value !== undefined) state.value = patch.value;
    if (patch.label !== undefined) {
      state.label = patch.label;
      if (labelEl) labelEl.textContent = patch.label;
    }
    if (patch.disabled !== undefined) state.disabled = patch.disabled;
    if (patch.hidden !== undefined) state.hidden = patch.hidden;
    if (patch.ariaLabel !== undefined) state.ariaLabel = patch.ariaLabel;
    if (patch.title !== undefined) state.title = patch.title;
    if (patch.className !== undefined) state.className = patch.className;
    if (patch.menuTheme !== undefined) state.menuTheme = patch.menuTheme;
    if ((patch.disabled || patch.hidden) && menu) close(false);
    syncTrigger();
    if (menu) {
      // 宿主改写选中值时同步默认活动项与 aria-activedescendant，避免键盘提交旧的活动项。
      if (valueChanged) {
        const nextActive =
          menuItems.find((item) => !item.disabled && item.dataset.value === state.value) ?? enabledItems()[0] ?? null;
        setActive(nextActive, keyboardActive, false);
      }
      updateMenuSelection();
    }
  };

  syncTrigger();
  update({});

  return {
    trigger,
    get element() {
      return menu;
    },
    update,
    refreshMenuTheme() {
      if (menu) applyMenuTheme(menu);
    },
    open,
    close,
    reposition() {
      if (menu) positionMenu();
    },
    destroy() {
      close(false);
      triggerEvents.abort();
      styleLease.dispose();
    },
  };
}
