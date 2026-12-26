import type { M3SchemeRoles } from '../features/m3-palette';
import { MENU_POPUP_CLOSE_EVENT } from '../features/menu-popup';
import { clamp, syncLayer, type PickerMenu } from './picker-popup';
import type { ColorPickerSchemePicker } from './color-panel';

const PANEL_CLASS = 'theme-settings-color-panel';
const CHECK_ICON =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9.55 18 4.2 12.65l1.4-1.4 3.95 3.95 8.85-8.85 1.4 1.4z"/></svg>';

export function paintSchemeMenu(menu: HTMLElement, roles: M3SchemeRoles) {
  menu.style.setProperty('--cp-menu-group-bg', roles.surfaceContainerLow);
  menu.style.setProperty('--cp-menu-selected-bg', roles.tertiaryContainer);
  menu.style.setProperty('--cp-menu-selected-fg', roles.onTertiaryContainer);
}

export function bindSchemeMenu(
  trigger: HTMLButtonElement,
  picker: ColorPickerSchemePicker,
  read: () => { schemeValue: string; roles: M3SchemeRoles }
): PickerMenu {
  let schemeMenu: HTMLElement | null = null;
  const closeMenu = (restoreFocus: boolean) => {
    if (!schemeMenu) return;
    const menu = schemeMenu;
    schemeMenu = null;
    const close = () => menu.remove();
    const event = new CustomEvent(MENU_POPUP_CLOSE_EVENT, { bubbles: true, cancelable: true, detail: { close } });
    if (menu.dispatchEvent(event)) close();
    trigger.removeAttribute('aria-controls');
    trigger.setAttribute('aria-expanded', 'false');
    if (restoreFocus) trigger.focus({ preventScroll: true });
  };
  const openMenu = (focus: 'selected' | 'last') => {
    if (schemeMenu || trigger.disabled) return;
    const { schemeValue, roles } = read();
    const menu = document.createElement('div');
    menu.className = `${PANEL_CLASS}__menu`;
    menu.id = `${PANEL_CLASS}-scheme-menu`;
    menu.setAttribute('role', 'listbox');
    menu.dataset.tsPopup = 'menu';
    menu.setAttribute('aria-label', picker.title);
    paintSchemeMenu(menu, roles);
    let group: HTMLDivElement | undefined;
    let previousLabel: string | undefined;
    const items: HTMLButtonElement[] = [];
    for (const option of picker.options) {
      if (!group || previousLabel !== option.group) {
        previousLabel = option.group;
        group = document.createElement('div');
        group.className = `${PANEL_CLASS}__menu-group`;
        group.setAttribute('role', 'presentation');
        if (option.group) {
          const header = document.createElement('div');
          header.className = `${PANEL_CLASS}__menu-group-label`;
          header.setAttribute('role', 'presentation');
          header.textContent = option.group;
          group.append(header);
        }
        menu.append(group);
      }
      const item = document.createElement('button');
      item.type = 'button';
      item.className = `${PANEL_CLASS}__menu-item`;
      item.dataset.value = option.value;
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(option.value === schemeValue));
      item.tabIndex = -1;
      const label = document.createElement('span');
      label.className = `${PANEL_CLASS}__menu-label`;
      label.textContent = option.label;
      const check = document.createElement('span');
      check.className = `${PANEL_CLASS}__menu-check`;
      check.setAttribute('aria-hidden', 'true');
      check.innerHTML = CHECK_ICON;
      // 未选中项也预留勾选槽，避免切换时文案跳动。
      item.append(check, label);
      item.addEventListener('click', () => {
        closeMenu(true);
        if (option.value !== schemeValue) picker.onChange(option.value);
      });
      group.append(item);
      items.push(item);
    }
    menu.addEventListener('keydown', (event) => {
      if (!items.length) return;
      const current = items.indexOf(document.activeElement as HTMLButtonElement);
      if (!['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      switch (event.key) {
        case 'ArrowDown':
          items[(current + 1) % items.length]?.focus();
          break;
        case 'ArrowUp':
          items[(current - 1 + items.length) % items.length]?.focus();
          break;
        case 'Home':
          items[0]?.focus();
          break;
        case 'End':
          items.at(-1)?.focus();
          break;
        default:
          items[current]?.click();
      }
    });
    menu.style.left = '0px';
    menu.style.top = '0px';
    menu.style.visibility = 'hidden';
    document.body.append(menu);
    schemeMenu = menu;
    trigger.setAttribute('aria-expanded', 'true');
    trigger.setAttribute('aria-controls', menu.id);
    syncLayer(menu);
    const rect = trigger.getBoundingClientRect();
    const width = Math.min(Math.max(160, Math.round(rect.width)), Math.max(160, window.innerWidth - 16));
    menu.style.width = `${width}px`;
    // 只在放不下时启用滚动，避免裁掉卡片阴影。
    if (menu.scrollHeight > menu.clientHeight) menu.style.overflowY = 'auto';
    const menuRect = menu.getBoundingClientRect();
    const gap = 4;
    const margin = 8;
    const spaceBelow = window.innerHeight - rect.bottom - margin;
    const spaceAbove = rect.top - margin;
    const openAbove = menuRect.height > spaceBelow && spaceAbove > spaceBelow;
    const top = clamp(
      openAbove ? rect.top - gap - menuRect.height : rect.bottom + gap,
      margin,
      Math.max(margin, window.innerHeight - menuRect.height - margin)
    );
    const left = clamp(rect.left, margin, Math.max(margin, window.innerWidth - menuRect.width - margin));
    menu.style.top = `${Math.round(top)}px`;
    menu.style.left = `${Math.round(left)}px`;
    menu.style.transformOrigin = openAbove ? 'bottom left' : 'top left';
    menu.style.visibility = '';

    const selected = items.find((item) => item.getAttribute('aria-selected') === 'true');
    const target = focus === 'last' ? items.at(-1) : (selected ?? items[0]);
    target?.focus({ preventScroll: true });
    if (menu.scrollHeight > menu.clientHeight) target?.scrollIntoView({ block: 'nearest' });
  };

  trigger.addEventListener('click', () => {
    if (schemeMenu) closeMenu(false);
    else openMenu('selected');
  });
  trigger.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openMenu(event.key === 'ArrowDown' ? 'selected' : 'last');
    }
  });
  return {
    trigger,
    get element() {
      return schemeMenu;
    },
    close: closeMenu,
  };
}
