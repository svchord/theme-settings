const VALUE_DESCRIPTOR = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;

export const HOST_FILTER_SELECTOR = 'input[data-type="font-search"], input[data-type="font-family-search"]';
export const HOST_MENU_CLASS = 'theme-select-host-menu';
const HOST_MENU_MIN_WIDTH_PROPERTY = '--theme-select-host-menu-min-width';
const FOCUS_CLASS = 'b3-list-item--focus';
const EDGE_FIRST_CLASS = 'theme-select-host-first';
const EDGE_LAST_CLASS = 'theme-select-host-last';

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
  // null 是未编辑的展示值，空串是用户清空后的筛选词。
  let query: string | null = null;
  let composing = false;
  let opening = false;
  let filter: HTMLInputElement | null = null;
  let menu: HTMLElement | null = null;
  let list: HTMLElement | null = null;
  let empty: HTMLElement | null = null;

  const setText = (value: string) => VALUE_DESCRIPTOR.set!.call(input, value);
  const moveCaretToEnd = () => input.setSelectionRange(input.value.length, input.value.length);
  const focusTrigger = () => {
    input.focus({ preventScroll: true });
    moveCaretToEnd();
  };

  // 思源在异步载入字体和每次勾选后会重写 value。筛选期间只更新待还原的展示值。
  Object.defineProperty(input, 'value', {
    configurable: true,
    enumerable: true,
    get: () => VALUE_DESCRIPTOR.get!.call(input),
    set(value: string) {
      displayValue = String(value);
      if (query === null) setText(displayValue);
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
    menu?.querySelectorAll('.' + FOCUS_CLASS).forEach((item) => item.classList.remove(FOCUS_CLASS));
    input.removeAttribute('aria-activedescendant');
  };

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
    if (item.id) input.setAttribute('aria-activedescendant', item.id);
    item.scrollIntoView?.({ block: 'nearest' });
    return true;
  };

  const forwardKey = (key: string) => {
    filter?.dispatchEvent(new KeyboardEvent('keydown', { key, code: key, bubbles: true, cancelable: true }));
  };

  const syncFilter = () => {
    if (!filter) return;
    if (query !== null && filter.placeholder) input.placeholder = filter.placeholder;
    filter.value = query ?? '';
    filter.dispatchEvent(new Event('input', { bubbles: true }));
    // 思源会自动聚焦第一条并保留原滚动位置，输入时应从结果开头重新浏览。
    clearMenuFocus();
    markMenuEdges();
    if (list) list.scrollTop = 0;
  };

  const beginEdit = () => {
    if (query !== null) return;
    // 在浏览器提交第一次编辑前替换整段展示值。事后按前缀截取无法处理退格、选区和中文输入。
    input.select();
    query = '';
  };

  const handleInput = () => {
    const value = input.value;
    if (query === null && value.startsWith(displayValue)) {
      // 部分输入源只派发 input，没有 beforeinput。
      query = value.slice(displayValue.length);
      setText(query);
    } else {
      query = value;
    }
    if (filter) syncFilter();
    else if (!opening) input.click();
  };

  const observer = new MutationObserver(() => {
    if (menu && (!filter?.isConnected || !menu.contains(filter) || !isMenuVisible(menu))) finishQuery();
  });

  const isSheet = () => menu?.classList.contains('b3-menu--fullscreen');

  const onMenuClick = (event: MouseEvent) => {
    // 宿主先移除“显示全部”按钮，再在窗口判断点击是否位于菜单外。
    if (!(event.target instanceof Element && event.target.closest('[data-type="show-all-fonts"]'))) return;
    event.stopPropagation();
    if (!isSheet()) {
      clearMenuFocus();
      focusTrigger();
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
    if (filter === nextFilter) {
      if (!isSheet() && document.activeElement === filter) focusTrigger();
      return;
    }
    if (filter) finishQuery();
    opening = false;
    filter = nextFilter;
    menu = nextMenu;
    list = menu.querySelector('.b3-list');
    menu.classList.add(HOST_MENU_CLASS);
    const width = Math.ceil(wrapper.getBoundingClientRect().width);
    if (width > 0) menu.style.setProperty(HOST_MENU_MIN_WIDTH_PROPERTY, `${width}px`);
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
      syncFilter();
      focusTrigger();
    }
  }

  function finishQuery() {
    observer.disconnect();
    menu?.removeEventListener('mousedown', keepInputFocus);
    menu?.removeEventListener('click', onMenuClick);
    menu?.classList.remove(HOST_MENU_CLASS);
    menu?.style.removeProperty(HOST_MENU_MIN_WIDTH_PROPERTY);
    clearMenuEdges();
    empty?.remove();
    empty = null;
    list = null;
    menu = null;
    filter = null;
    opening = false;
    composing = false;
    query = null;
    input.setAttribute('aria-expanded', 'false');
    restoreAttr('placeholder');
    restoreAttr('aria-controls');
    restoreAttr('aria-activedescendant');
    setText(displayValue);
    if (document.activeElement === input) moveCaretToEnd();
  }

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
      if (filter) event.stopImmediatePropagation();
      else opening = true;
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
  input.addEventListener('beforeinput', beginEdit, { signal });
  input.addEventListener(
    'compositionstart',
    () => {
      composing = true;
      beginEdit();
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
      if (originalOwnValue) Object.defineProperty(input, 'value', originalOwnValue);
      else Reflect.deleteProperty(input, 'value');
      for (const name of originalAttrs.keys()) restoreAttr(name);
      wrapper.classList.remove('theme-select-host-field--editable');
    },
  };
}
