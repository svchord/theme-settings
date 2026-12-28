import { watchMutations } from '../../dom-mutation';

const VALUE_DESCRIPTOR = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;

export const HOST_FILTER_SELECTOR = 'input[data-type="font-search"], input[data-type="font-family-search"]';
export const HOST_MENU_CLASS = 'theme-select-host-menu';
const HOST_MENU_READY_CLASS = 'theme-select-host-menu--ready';
const HOST_MENU_MIN_WIDTH_PROPERTY = '--theme-select-host-menu-min-width';
const HOST_MENU_MAX_HEIGHT_PROPERTY = '--theme-select-host-menu-max-height';
const HOST_MENU_ITEMS_MAX_HEIGHT = 276;
const FOCUS_CLASS = 'b3-list-item--focus';
const EDGE_FIRST_CLASS = 'theme-select-host-first';
const EDGE_LAST_CLASS = 'theme-select-host-last';
const HOST_SELECTED_CLASS = 'theme-select-host-selected';

export interface HostSearchEntry {
  attachFilter(filter: HTMLInputElement, menu: HTMLElement): void;
  finishQuery(): void;
  destroy(): void;
}

export function isSearchableHostTrigger(input: HTMLInputElement): boolean {
  return input.dataset.type === 'fontFamilyMenu' || Boolean(input.closest('[data-font-config-key]'));
}

export function isMenuVisible(menu: HTMLElement): boolean {
  return (
    menu.isConnected &&
    !menu.hidden &&
    !menu.classList.contains('fn__none') &&
    menu.style.display !== 'none' &&
    menu.style.visibility !== 'hidden' &&
    menu.getAttribute('aria-hidden') !== 'true'
  );
}

export function createHostSearchEntry(input: HTMLInputElement, wrapper: HTMLElement): HostSearchEntry {
  const abort = new AbortController();
  const { signal } = abort;
  const originalOwnValue = Object.getOwnPropertyDescriptor(input, 'value');
  const originalAttrs = new Map<string, string | null>();
  for (const name of [
    'readonly',
    'role',
    'aria-autocomplete',
    'aria-haspopup',
    'aria-expanded',
    'aria-controls',
    'aria-activedescendant',
    'placeholder',
  ]) {
    originalAttrs.set(name, input.getAttribute(name));
  }
  const restoreAttr = (name: string) => {
    const value = originalAttrs.get(name);
    if (value == null) input.removeAttribute(name);
    else input.setAttribute(name, value);
  };

  let displayValue = input.value;
  let composing = false;
  let opening = false;
  let filter: HTMLInputElement | null = null;
  let menu: HTMLElement | null = null;
  let list: HTMLElement | null = null;
  let empty: HTMLElement | null = null;
  let showAllFonts = false;
  let keyboardFocus = false;
  let lastQueryKey: string | null = null;
  let readyFrame = 0;

  const isSheet = () => menu?.classList.contains('b3-menu--fullscreen');
  const isCodeFontMenu = () => {
    const key = input.closest('[data-font-config-key]')?.getAttribute('data-font-config-key') ?? '';
    return key.endsWith('codeFontFamilies');
  };
  const MONOSPACE_SPACINGS = new Set(['monospace', 'dual', 'character-cell']);
  // 宿主原生筛选用 label.dataset.search（含 regular/standard 等多语言样式词），
  // 输入单个字母会命中大量无关字体；这里只按可见字体名重新过滤。
  const applyFontFilter = () => {
    if (!list || !filter) return false;
    const query = filter.value.trim().toLowerCase();
    const codeFont = isCodeFontMenu();
    // 普通字体菜单的可见性只由筛选词决定；勾选/取消仅改选中态时不必再扫 500+ 行。
    if (!codeFont && query === lastQueryKey) return false;
    lastQueryKey = codeFont ? null : query;
    let visibleCount = 0;
    let changed = false;
    for (const row of Array.from(list.querySelectorAll<HTMLElement>('.b3-list-item'))) {
      const label = row.querySelector<HTMLElement>('.b3-menu__label');
      const name = (label?.dataset.name ?? label?.textContent ?? row.textContent ?? '').trim().toLowerCase();
      const spacing = label?.dataset.spacing ?? '';
      const base =
        !codeFont || showAllFonts || Boolean(row.querySelector('.b3-menu__checked')) || MONOSPACE_SPACINGS.has(spacing);
      const visible = base && (!query || name.includes(query));
      const hidden = !visible;
      if (row.classList.contains('fn__none') !== hidden) {
        row.classList.toggle('fn__none', hidden);
        changed = true;
      }
      if (visible) visibleCount++;
    }
    empty?.classList.toggle('theme-select-host-empty--visible', visibleCount === 0);
    return changed;
  };
  const setText = (value: string) => VALUE_DESCRIPTOR.set!.call(input, value);
  const editableValue = (value: string) => (value.trim() ? (/,\s*$/.test(value) ? value : `${value}, `) : '');
  // 宿主 .b3-select 自带 overflow clip + ellipsis，程序化移动光标不会自动滚动输入框；
  // 不显式滚到末尾时，光标和新追加/移除的字体都落在可视区外，看起来像完全没变。
  const moveCaretToEnd = () => {
    input.setSelectionRange(input.value.length, input.value.length);
    input.scrollLeft = input.scrollWidth;
  };
  const focusTrigger = () => {
    input.focus({ preventScroll: true });
    moveCaretToEnd();
  };
  // 与 Compose MultiAutocompleteExposedDropdownMenuSample 一致：逗号分隔 token，筛选当前光标所在 token。
  const currentToken = () => {
    const text = input.value;
    const startSelection = input.selectionStart ?? text.length;
    const endSelection = input.selectionEnd ?? startSelection;
    if (startSelection !== endSelection) return '';
    let start = startSelection;
    while (start > 0 && text[start - 1] !== ',') start--;
    while (start < startSelection && text[start] === ' ') start++;
    let end = startSelection;
    while (end < text.length && text[end] !== ',') end++;
    return text.slice(start, end).trim();
  };

  // 思源在异步载入字体和勾选/取消字体后会重写 value。菜单打开时保留输入区为可编辑逗号 token 列表：
  // 勾选后补上 ", " 并清空筛选词恢复完整列表，取消选中时直接移除对应字体同样保持可继续输入的状态。
  Object.defineProperty(input, 'value', {
    configurable: true,
    enumerable: true,
    get: () => VALUE_DESCRIPTOR.get!.call(input),
    set(value: string) {
      const next = String(value);
      if (next === displayValue) return;
      displayValue = next;
      if (filter && !isSheet()) {
        setText(editableValue(displayValue));
        moveCaretToEnd();
        syncFilter();
        return;
      }
      setText(displayValue);
      if (document.activeElement === input) moveCaretToEnd();
    },
  });
  // 移动端的遮罩会挡住触发字段，筛选留在底部菜单里。
  const mobile = document.documentElement.dataset.frontend?.includes('mobile');
  if (!mobile) input.removeAttribute('readonly');
  input.setAttribute('role', 'combobox');
  input.setAttribute('aria-autocomplete', 'list');
  input.setAttribute('aria-haspopup', 'listbox');
  input.setAttribute('aria-expanded', 'false');
  wrapper.classList.add('theme-select-host-field--editable');

  const clearMenuFocus = () => {
    keyboardFocus = false;
    menu?.querySelectorAll('.' + FOCUS_CLASS).forEach((item) => item.classList.remove(FOCUS_CLASS));
    input.removeAttribute('aria-activedescendant');
  };

  // 宿主在勾选/取消后异步调用 Jn，发现没有焦点项会再次给首项补上 b3-list-item--focus；
  // 只保留我们键盘导航产生的焦点，其余宿主默认灰底一律清掉。
  const focusObserver = watchMutations({
    subtree: true,
    attributes: true,
    attributeFilter: ['class'],
    onRecords() {
      if (isSheet() || keyboardFocus) return;
      if (menu?.querySelector('.' + FOCUS_CLASS)) clearMenuFocus();
    },
  });

  // 宿主勾选/取消字体时只增删自己的 .b3-menu__checked；同步成行 class 驱动选中样式，
  // 避免 CSS :has() 在 500+ 行字体列表里每次勾选都整表重算样式。
  const syncHostSelected = (row: HTMLElement) => {
    row.classList.toggle(HOST_SELECTED_CLASS, Boolean(row.querySelector(':scope > .b3-menu__checked')));
  };
  const syncHostSelectedFromMarkers = () => {
    if (!list) return;
    list
      .querySelectorAll<HTMLElement>('.' + HOST_SELECTED_CLASS)
      .forEach((row) => row.classList.remove(HOST_SELECTED_CLASS));
    list.querySelectorAll('.b3-menu__checked').forEach((icon) => {
      icon.closest<HTMLElement>('.b3-list-item')?.classList.add(HOST_SELECTED_CLASS);
    });
  };
  const checkObserver = watchMutations({
    childList: true,
    subtree: true,
    onRecords(records) {
      const rows = new Set<HTMLElement>();
      for (const record of records) {
        const row = record.target instanceof Element ? record.target.closest<HTMLElement>('.b3-list-item') : null;
        if (!row) continue;
        for (const nodes of [record.addedNodes, record.removedNodes]) {
          for (const node of nodes) {
            if (
              node instanceof Element &&
              (node.classList.contains('b3-menu__checked') || Boolean(node.querySelector('.b3-menu__checked')))
            ) {
              rows.add(row);
              break;
            }
          }
        }
      }
      rows.forEach(syncHostSelected);
    },
  });

  const visibleItems = () =>
    Array.from(menu?.querySelectorAll<HTMLElement>('.b3-list-item:not(.fn__none):not([hidden])') ?? []).filter(
      (item) => item.style.display !== 'none'
    );

  const clearMenuEdges = () => {
    menu?.querySelectorAll(`.${EDGE_FIRST_CLASS}, .${EDGE_LAST_CLASS}`).forEach((item) => {
      item.classList.remove(EDGE_FIRST_CLASS, EDGE_LAST_CLASS);
    });
  };

  const markMenuEdges = () => {
    clearMenuEdges();
    const items = visibleItems();
    items[0]?.classList.add(EDGE_FIRST_CLASS);
    items.at(-1)?.classList.add(EDGE_LAST_CLASS);
  };

  const focusItem = (key: string) => {
    const items = visibleItems();
    if (!items.length) return false;
    const current = items.findIndex((item) => item.classList.contains(FOCUS_CLASS));
    let index = 0;
    if (key === 'End') index = items.length - 1;
    if (key === 'ArrowDown') index = (current + 1) % items.length;
    if (key === 'ArrowUp') index = (current <= 0 ? items.length : current) - 1;
    if (key === 'Enter' && current >= 0) return true;
    clearMenuFocus();
    const item = items[index];
    item.classList.add(FOCUS_CLASS);
    keyboardFocus = true;
    if (item.id) input.setAttribute('aria-activedescendant', item.id);
    item.scrollIntoView?.({ block: 'nearest' });
    return true;
  };

  const forwardKey = (key: string) => {
    filter?.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }));
  };

  const syncFilter = (initial = false) => {
    if (!filter) return;
    const nextValue = currentToken();
    const filterChanged = filter.value !== nextValue;
    if (filterChanged) {
      filter.value = nextValue;
      filter.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const visibilityChanged = applyFontFilter();
    // 思源会自动聚焦第一条并保留原滚动位置，输入时应从结果开头重新浏览。
    clearMenuFocus();
    if (filterChanged || visibilityChanged || initial) markMenuEdges();
    if (filterChanged && list) list.scrollTop = 0;
  };

  const handleInput = () => {
    if (filter) {
      if (!isSheet()) syncFilter();
      return;
    }
    if (!opening) input.click();
  };

  const observer = watchMutations({
    onRecords() {
      if (menu && (!filter?.isConnected || !menu.contains(filter) || !isMenuVisible(menu))) finishQuery();
    },
  });

  const onMenuClick = (event: MouseEvent) => {
    if (isSheet()) return;
    if (event.target instanceof Element && event.target.closest('[data-type="show-all-fonts"]')) {
      // 宿主先移除“显示全部”按钮，再在窗口判断点击是否位于菜单外。
      event.stopPropagation();
      showAllFonts = true;
      syncFilter();
      focusTrigger();
      return;
    }
    if (event.target instanceof Element && event.target.closest('.b3-list-item')) {
      clearMenuFocus();
    }
  };

  const keepInputFocus = (event: MouseEvent) => {
    if (
      !isSheet() &&
      event.button === 0 &&
      event.target instanceof Element &&
      event.target.closest('.b3-list-item, [data-type="show-all-fonts"]')
    ) {
      event.preventDefault();
    }
  };

  function attachFilter(nextFilter: HTMLInputElement, nextMenu: HTMLElement) {
    if (filter === nextFilter && menu === nextMenu && nextFilter.isConnected && nextMenu.contains(nextFilter)) return;
    if (filter) finishQuery();
    opening = false;
    filter = nextFilter;
    menu = nextMenu;
    list = menu.querySelector('.b3-list');
    // 首帧不启用勾选槽过渡：打开菜单时所有字体行一次性套用面板样式，若同时过渡会整表重排。
    menu.classList.add(HOST_MENU_CLASS);
    if (readyFrame) cancelAnimationFrame(readyFrame);
    const openedMenu = menu;
    readyFrame = requestAnimationFrame(() => {
      readyFrame = 0;
      if (menu === openedMenu) openedMenu.classList.add(HOST_MENU_READY_CLASS);
    });
    showAllFonts = false;
    lastQueryKey = null;
    if (list) {
      syncHostSelectedFromMarkers();
      focusObserver.observe(list);
      checkObserver.observe(list);
    }
    const width = Math.ceil(wrapper.getBoundingClientRect().width);
    if (width > 0) menu.style.setProperty(HOST_MENU_MIN_WIDTH_PROPERTY, `${width}px`);
    const items = menu.querySelector<HTMLElement>('.b3-menu__items');
    const hostMaxHeight = Number.parseFloat(items?.style.maxHeight ?? '');
    const itemsMaxHeight =
      Number.isFinite(hostMaxHeight) && hostMaxHeight > 0
        ? Math.min(HOST_MENU_ITEMS_MAX_HEIGHT, hostMaxHeight)
        : HOST_MENU_ITEMS_MAX_HEIGHT;
    menu.style.setProperty(HOST_MENU_MAX_HEIGHT_PROPERTY, `${itemsMaxHeight}px`);
    input.setAttribute('aria-expanded', 'true');
    if (list) {
      if (list.id) input.setAttribute('aria-controls', list.id);
      empty = document.createElement('div');
      empty.className = 'theme-select-host-empty';
      empty.setAttribute('role', 'status');
      empty.textContent = window.siyuan?.languages?.emptyContent ?? '未找到相关内容';
      list.after(empty);
    }
    menu.addEventListener('mousedown', keepInputFocus);
    menu.addEventListener('click', onMenuClick);
    observer.observe(menu, {
      attributes: true,
      attributeFilter: ['class', 'style', 'hidden', 'aria-hidden'],
      childList: true,
    });
    if (menu.parentNode) observer.observe(menu.parentNode, { childList: true });
    if (filter.parentElement && filter.parentElement !== menu)
      observer.observe(filter.parentElement, { childList: true });
    if (!isSheet()) {
      if (input.value === displayValue) {
        setText(editableValue(displayValue));
        moveCaretToEnd();
      }
      syncFilter(true);
      if (document.activeElement !== input) focusTrigger();
      else moveCaretToEnd();
    }
  }

  function finishQuery() {
    observer.disconnect();
    focusObserver.disconnect();
    checkObserver.disconnect();
    if (readyFrame) {
      cancelAnimationFrame(readyFrame);
      readyFrame = 0;
    }
    menu?.classList.remove(HOST_MENU_CLASS, HOST_MENU_READY_CLASS);
    list
      ?.querySelectorAll<HTMLElement>('.' + HOST_SELECTED_CLASS)
      .forEach((row) => row.classList.remove(HOST_SELECTED_CLASS));
    menu?.removeEventListener('mousedown', keepInputFocus);
    menu?.removeEventListener('click', onMenuClick);
    menu?.style.removeProperty(HOST_MENU_MIN_WIDTH_PROPERTY);
    menu?.style.removeProperty(HOST_MENU_MAX_HEIGHT_PROPERTY);
    clearMenuEdges();
    empty?.remove();
    empty = null;
    list = null;
    menu = null;
    filter = null;
    showAllFonts = false;
    lastQueryKey = null;
    opening = false;
    composing = false;
    input.setAttribute('aria-expanded', 'false');
    restoreAttr('placeholder');
    restoreAttr('aria-controls');
    restoreAttr('aria-activedescendant');
    setText(displayValue);
    if (document.activeElement === input) moveCaretToEnd();
  }

  // 箭头是 pointer-events:none 的视觉层，点击会落在触发 input 上；按箭头命中区域区分
  // 「点文字继续编辑/筛选」与「点图标收起菜单」。
  const isArrowClick = (event: MouseEvent) => {
    const target = wrapper.querySelector<HTMLElement>('.theme-select-trigger__arrow');
    const rect = target?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return false;
    const pad = 8;
    return (
      event.clientX >= rect.left - pad &&
      event.clientX <= rect.right + pad &&
      event.clientY >= rect.top - pad &&
      event.clientY <= rect.bottom + pad
    );
  };

  const toggle = () => {
    if (filter) {
      if (!isSheet()) forwardKey('Escape');
      return;
    }
    focusTrigger();
    input.click();
  };

  input.addEventListener(
    'focus',
    () => {
      // 点击或聚焦触发字段时统一把光标放到当前值/筛选词末尾。
      moveCaretToEnd();
    },
    { signal }
  );
  input.addEventListener(
    'click',
    (event) => {
      if (filter) {
        event.stopImmediatePropagation();
        if (!isSheet() && isArrowClick(event)) {
          toggle();
          return;
        }
        moveCaretToEnd();
        if (!isSheet()) syncFilter();
        return;
      }
      opening = true;
      moveCaretToEnd();
    },
    { signal, capture: true }
  );
  input.addEventListener(
    'blur',
    () => {
      if (opening && !filter) opening = false;
    },
    { signal }
  );
  input.addEventListener(
    'compositionstart',
    () => {
      composing = true;
    },
    { signal }
  );
  input.addEventListener(
    'compositionend',
    () => {
      composing = false;
      handleInput();
    },
    { signal }
  );
  input.addEventListener(
    'input',
    (event) => {
      if (!composing && !(event as InputEvent).isComposing) handleInput();
    },
    { signal }
  );
  input.addEventListener(
    'keydown',
    (event) => {
      if (composing || event.isComposing || event.keyCode === 229) {
        event.stopPropagation();
        return;
      }
      if (isSheet()) return;
      if (!filter) {
        if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key) && !opening) {
          event.preventDefault();
          event.stopPropagation();
          input.click();
        }
        return;
      }
      event.stopPropagation();
      if (event.key === 'Tab' || event.key === 'Escape') {
        if (event.key === 'Escape') event.preventDefault();
        forwardKey('Escape');
      } else if (['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter'].includes(event.key)) {
        event.preventDefault();
        if (focusItem(event.key) && event.key === 'Enter') forwardKey('Enter');
      }
    },
    { signal }
  );

  return {
    attachFilter,
    finishQuery,
    destroy() {
      abort.abort();
      finishQuery();
      observer.dispose();
      focusObserver.dispose();
      checkObserver.dispose();
      if (originalOwnValue) Object.defineProperty(input, 'value', originalOwnValue);
      else Reflect.deleteProperty(input, 'value');
      for (const name of originalAttrs.keys()) restoreAttr(name);
      wrapper.classList.remove('theme-select-host-field--editable');
    },
  };
}
