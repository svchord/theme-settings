import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountSelect, selectFeature, type SelectHandle } from '@/features/select';
import { DisposableStore } from '@/lifecycle';

const disposables = new DisposableStore();
const handles: SelectHandle[] = [];

function mountHandle(options: Parameters<typeof mountSelect>[0]) {
  const handle = mountSelect(options);
  handles.push(handle);
  return handle;
}

function mountHost(options: Record<string, unknown> = {}) {
  selectFeature.mount({ root: document.documentElement, options, disposables });
}

async function waitForSync() {
  await Promise.resolve();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function key(target: Element, name: string, init: KeyboardEventInit = {}) {
  return target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }));
}

const nativeInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;

function typeInto(input: HTMLInputElement, value: string) {
  nativeInputValue.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function clickKey(target: Element, name: string) {
  key(target, name);
  target.dispatchEvent(new KeyboardEvent('keyup', { key: name, bubbles: true, cancelable: true }));
}

describe('select component', () => {
  afterEach(() => {
    for (const handle of handles.splice(0)) handle.destroy();
    disposables.clear();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('field 场景使用内嵌 label、分组菜单并支持键盘与 Tab 焦点移交', () => {
    const changes: string[] = [];
    const handle = mountHandle({
      variant: 'field',
      label: '配色风格',
      value: 'tonal-spot',
      options: [
        { value: 'tonal-spot', label: '柔和', group: '跟随色相' },
        { value: 'expressive', label: '表现力', group: '跟随色相' },
        { value: 'gm3', label: 'Google 官方蓝', group: '预设' },
      ],
      onChange: (next) => changes.push(next),
    });
    const nextButton = document.createElement('button');
    document.body.append(handle.trigger, nextButton);

    expect(handle.trigger.className).toContain('theme-select-trigger--field');
    expect(handle.trigger.querySelector('.theme-select-trigger__label')?.textContent).toBe('配色风格');
    expect(handle.trigger.querySelector('.theme-select-trigger__value')?.textContent).toBe('柔和');
    expect(handle.trigger.getAttribute('aria-labelledby')).toBeTruthy();
    expect(handle.trigger.getAttribute('aria-expanded')).toBe('false');

    handle.trigger.click();
    const menu = document.querySelector<HTMLElement>('.theme-select-menu')!;
    expect(menu).not.toBeNull();
    expect(menu.style.getPropertyValue('--ts-select-menu-group-bg')).toBe('');
    expect(Array.from(menu.querySelectorAll('.theme-select-menu__group-label'), (el) => el.textContent)).toEqual([
      '跟随色相',
      '预设',
    ]);
    const options = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="option"]'));
    expect(options.map((option) => option.dataset.value)).toEqual(['tonal-spot', 'expressive', 'gm3']);
    expect(options.map((option) => option.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(document.activeElement).toBe(options[0]);

    key(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(options[1]);
    key(document.activeElement!, 'End');
    expect(document.activeElement).toBe(options[2]);
    key(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(options[0]);
    key(document.activeElement!, 'ArrowUp');
    expect(document.activeElement).toBe(options[2]);
    key(document.activeElement!, 'Home');
    expect(document.activeElement).toBe(options[0]);

    key(document.activeElement!, 'Escape');
    expect(document.querySelector('.theme-select-menu')).toBeNull();
    expect(document.activeElement).toBe(handle.trigger);
    expect(handle.trigger.getAttribute('aria-expanded')).toBe('false');

    handle.trigger.click();
    expect(document.querySelector('.theme-select-menu')).not.toBeNull();
    key(document.activeElement!, 'Tab');
    expect(document.querySelector('.theme-select-menu')).toBeNull();
    expect(document.activeElement).toBe(nextButton);

    handle.trigger.click();
    const expressive = document.querySelector<HTMLButtonElement>('.theme-select-menu [data-value="expressive"]')!;
    expressive.click();
    expect(changes).toEqual(['expressive']);
    expect(document.querySelector('.theme-select-menu')).toBeNull();
    expect(document.activeElement).toBe(handle.trigger);
    expect(handle.trigger.querySelector('.theme-select-trigger__value')?.textContent).toBe('表现力');
  });

  it('compact 场景同步 value、disabled、hidden 与动态 options，菜单主题可刷新', () => {
    const changes: string[] = [];
    let selectedBg = '#ffd8e4';
    const handle = mountHandle({
      variant: 'compact',
      value: 'a',
      ariaLabel: '样式',
      className: 'fn__size200',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B', disabled: true },
      ],
      menuTheme: () => ({ groupBg: '#f8fafd', selectedBg, selectedFg: '#633b48' }),
      onChange: (next) => changes.push(next),
    });
    document.body.append(handle.trigger);

    expect(handle.trigger.className).toContain('theme-select-trigger--compact');
    expect(handle.trigger.className).toContain('fn__size200');
    expect(handle.trigger.getAttribute('aria-label')).toBe('样式');
    expect(handle.trigger.textContent).toBe('A');

    handle.trigger.click();
    const menu = document.querySelector<HTMLElement>('.theme-select-menu')!;
    expect(menu.style.getPropertyValue('--ts-select-menu-group-bg')).toBe('#f8fafd');
    expect(menu.style.getPropertyValue('--ts-select-menu-selected-bg')).toBe('#ffd8e4');
    const disabledOption = menu.querySelector<HTMLButtonElement>('[data-value="b"]')!;
    expect(disabledOption.disabled).toBe(true);
    // 禁用项不能通过方向键聚焦，也不能触发选择。
    key(document.activeElement!, 'ArrowDown');
    expect(document.activeElement).toBe(menu.querySelector('[data-value="a"]'));
    disabledOption.click();
    expect(changes).toEqual([]);

    selectedBg = '#c4eed0';
    handle.refreshMenuTheme();
    expect(menu.style.getPropertyValue('--ts-select-menu-selected-bg')).toBe('#c4eed0');

    handle.update({ value: 'b', disabled: true, hidden: true });
    expect(handle.trigger.textContent).toBe('B');
    expect(handle.trigger.disabled).toBe(true);
    expect(handle.trigger.hidden).toBe(true);
    expect(document.querySelector('.theme-select-menu')).toBeNull();

    handle.update({ options: [{ value: 'c', label: 'C' }], value: 'c', disabled: false, hidden: false, className: '' });
    expect(handle.trigger.textContent).toBe('C');
    expect(handle.trigger.className).not.toContain('fn__size200');
    handle.trigger.click();
    expect(Array.from(document.querySelectorAll('[role="option"]'), (el) => el.textContent)).toEqual(['C']);
  });
});

describe('selectFeature（宿主 .b3-select 替换）', () => {
  afterEach(() => {
    disposables.clear();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('替换单值 select，保留原生命令事件并同步选项、禁用、隐藏和程序化赋值', async () => {
    document.body.innerHTML = `
      <label class="b3-label">
        <span class="b3-label__text">排序</span>
        <select id="sort" class="b3-select fn__size200" aria-label="排序方式">
          <optgroup label="常用">
            <option value="viewed" selected>最近查看</option>
            <option value="created">创建时间</option>
          </optgroup>
          <option value="updated">更新时间</option>
        </select>
      </label>
      <select class="b3-select" multiple size="3"><option value="x">X</option></select>
      <select class="other"><option value="o">O</option></select>
    `;
    const select = document.querySelector<HTMLSelectElement>('#sort')!;
    const events: string[] = [];
    select.addEventListener('input', () => events.push('input'));
    select.addEventListener('change', () => events.push('change'));
    mountHost();

    const trigger = document.querySelector<HTMLButtonElement>('.theme-select-trigger')!;
    expect(select.classList.contains('theme-select-native')).toBe(true);
    expect(trigger).not.toBeNull();
    expect(trigger.previousElementSibling).toBe(select);
    expect(trigger.className).toContain('fn__size200');
    expect(trigger.className).not.toContain('b3-select');
    expect(trigger.getAttribute('aria-label')).toBe('排序方式');
    expect(trigger.textContent).toBe('最近查看');
    // 多选和无关 select 保持宿主原生。
    expect(document.querySelectorAll('.theme-select-trigger')).toHaveLength(1);

    trigger.click();
    expect(Array.from(document.querySelectorAll('.theme-select-menu__group-label'), (el) => el.textContent)).toEqual([
      '常用',
    ]);
    document.querySelector<HTMLButtonElement>('.theme-select-menu [data-value="updated"]')!.click();
    expect(select.value).toBe('updated');
    expect(events).toEqual(['input', 'change']);
    expect(trigger.textContent).toBe('更新时间');

    select.append(new Option('最新修改', 'latest'));
    await waitForSync();
    trigger.click();
    expect(document.querySelector('.theme-select-menu [data-value="latest"]')).not.toBeNull();
    document.querySelector<HTMLButtonElement>('.theme-select-menu [data-value="latest"]')!.click();
    expect(select.value).toBe('latest');
    expect(trigger.textContent).toBe('最新修改');

    select.disabled = true;
    await waitForSync();
    expect(trigger.disabled).toBe(true);
    select.disabled = false;
    select.classList.add('fn__none');
    await waitForSync();
    expect(trigger.hidden).toBe(true);
    expect(trigger.classList.contains('fn__none')).toBe(true);
    select.classList.remove('fn__none');
    await waitForSync();
    expect(trigger.hidden).toBe(false);

    // 宿主直接写 value 不派发事件时，打开前同步当前值。
    select.value = 'created';
    trigger.click();
    expect(trigger.textContent).toBe('创建时间');
    const selected = document.querySelector<HTMLButtonElement>('.theme-select-menu [aria-selected="true"]');
    expect(selected?.dataset.value).toBe('created');
    expect(document.activeElement).toBe(selected);
    key(document.activeElement!, 'Escape');

    disposables.clear();
    expect(select.classList.contains('theme-select-native')).toBe(false);
    expect(document.querySelector('.theme-select-trigger')).toBeNull();
    expect(document.querySelector('.theme-select-menu')).toBeNull();
    expect(select.value).toBe('created');
  });

  it('接管运行中新增的 select，并跳过禁用选项和阻止隐藏项', async () => {
    mountHost();
    const select = document.createElement('select');
    select.className = 'b3-select fn__block';
    select.innerHTML = '<option value="a">A</option><option value="b" disabled>B</option>';
    document.body.append(select);
    await waitForSync();

    const trigger = document.querySelector<HTMLButtonElement>('.theme-select-trigger')!;
    expect(trigger).not.toBeNull();
    expect(trigger.className).toContain('fn__block');
    trigger.click();
    const options = Array.from(document.querySelectorAll<HTMLButtonElement>('.theme-select-menu [role="option"]'));
    expect(options.map((option) => [option.dataset.value, option.disabled])).toEqual([
      ['a', false],
      ['b', true],
    ]);

    // 点击外部关闭菜单且不改值。
    document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    expect(document.querySelector('.theme-select-menu')).toBeNull();
    expect(select.value).toBe('a');
  });

  it('为宿主 input[data-menu] 触发字段补充 Text field 尾部 icon，并在卸载时还原', async () => {
    document.body.innerHTML = `
      <label class="b3-label config-item">
        <input id="font" class="b3-select fn__flex-center fn__size200" data-menu="true" value="HarmonyOS Sans SC">
      </label>
      <input class="b3-select" data-menu="true" data-theme-select-skip value="skip">
    `;
    const input = document.querySelector<HTMLInputElement>('#font')!;
    const host = input.parentElement!;
    mountHost();
    await waitForSync();

    const wrapper = input.parentElement!;
    expect(wrapper.classList.contains('theme-select-host-field')).toBe(true);
    expect(wrapper.parentElement).toBe(host);
    expect(wrapper.querySelector('.theme-select-trigger__arrow svg')).not.toBeNull();
    expect(input.value).toBe('HarmonyOS Sans SC');
    expect(document.querySelectorAll('.theme-select-host-field')).toHaveLength(1);

    const skipped = document.querySelector<HTMLInputElement>('[data-theme-select-skip]')!;
    expect(skipped.parentElement).toBe(document.body);

    disposables.clear();
    expect(input.parentElement).toBe(host);
    expect(document.querySelector('.theme-select-host-field')).toBeNull();
    expect(input.value).toBe('HarmonyOS Sans SC');
  });

  it('外观字体选择器触发字段可直接输入筛选、转发键盘并在关闭后恢复当前已选值', async () => {
    document.body.innerHTML = `
      <div class="config-item" data-font-config-key="globalFontFamilies">
        <input id="appearance.globalFontFamilies" class="b3-select fn__flex-center fn__size200" data-menu="true" readonly value="HarmonyOS Sans SC, Segoe UI">
      </div>
      <div id="commonMenu" class="b3-menu fn__none"></div>
    `;
    const input = document.querySelector<HTMLInputElement>('[id="appearance.globalFontFamilies"]')!;
    const host = input.parentElement!;
    const menu = document.querySelector<HTMLElement>('#commonMenu')!;
    const filterKeys: string[] = [];
    const filterQueries: string[] = [];
    let filter: HTMLInputElement | null = null;
    let list: HTMLElement | null = null;
    const closeMenu = () => {
      input.setAttribute('aria-expanded', 'false');
      menu.classList.add('fn__none');
    };
    const markFirstItemFocused = () => {
      list?.querySelectorAll('.b3-list-item--focus').forEach((item) => item.classList.remove('b3-list-item--focus'));
      list?.querySelector('.b3-list-item')?.classList.add('b3-list-item--focus');
    };
    input.addEventListener('click', async () => {
      await Promise.resolve();
      input.value = 'HarmonyOS Sans SC, Segoe UI';
      menu.dataset.name = 'appearanceFontFamily-globalFontFamilies';
      menu.classList.remove('fn__none');
      menu.innerHTML = `
        <div class="b3-menu__filter">
          <div class="fn__flex"><input data-type="font-search"></div>
        </div>
        <div class="b3-list" data-type="available-fonts">
          <div class="b3-list-item"><span class="b3-menu__label">HarmonyOS Sans SC</span></div>
          <div class="b3-list-item"><span class="b3-menu__label">Segoe UI</span></div>
        </div>
      `;
      filter = menu.querySelector<HTMLInputElement>('[data-type="font-search"]')!;
      list = menu.querySelector<HTMLElement>('[data-type="available-fonts"]')!;
      markFirstItemFocused();
      filter.addEventListener('input', () => {
        filterQueries.push(filter!.value);
        markFirstItemFocused();
      });
      filter.addEventListener('keydown', (event) => {
        filterKeys.push(event.key);
        if (event.key === 'Escape') closeMenu();
        if (event.key === 'Enter') input.value = 'Segoe UI';
      });
      filter.focus();
    });
    mountHost();
    await waitForSync();

    const wrapper = input.parentElement!;
    expect(wrapper.parentElement).toBe(host);
    expect(wrapper.classList.contains('theme-select-host-field--editable')).toBe(true);
    expect(input.hasAttribute('readonly')).toBe(false);
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-expanded')).toBe('false');

    input.click();
    await waitForSync();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.value).toBe('HarmonyOS Sans SC, Segoe UI');
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(menu.querySelector('.b3-list-item--focus')).toBeNull();
    expect(menu.querySelector('.b3-list-item:first-child')?.classList.contains('theme-select-host-first')).toBe(true);
    expect(menu.querySelector('.b3-list-item:last-child')?.classList.contains('theme-select-host-last')).toBe(true);
    expect(input.hasAttribute('placeholder')).toBe(false);
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);
    expect(menu.style.getPropertyValue('--theme-select-host-menu-min-width')).toBe('');
    expect(filterQueries).toEqual(['']);

    // 菜单已开时再点触发字段：不触发宿主二次 toggle，光标移到末尾并保持菜单打开。
    input.setSelectionRange(0, 0);
    input.click();
    await waitForSync();
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);

    // 光标在末尾直接输入时，第一字先截掉展示值前缀成为筛选词。
    typeInto(input, `${input.value}s`);
    expect(input.value).toBe('s');
    expect(input.selectionStart).toBe(1);
    expect(input.selectionEnd).toBe(1);
    expect(filterQueries.at(-1)).toBe('s');
    expect(menu.querySelector('.b3-list-item--focus')).toBeNull();

    typeInto(input, 'sego');
    expect(input.value).toBe('sego');
    expect(menu.querySelector<HTMLInputElement>('[data-type="font-search"]')!.value).toBe('sego');
    expect(filterQueries.at(-1)).toBe('sego');
    expect(menu.querySelector('.b3-list-item--focus')).toBeNull();

    // 已有筛选词时再次点击触发字段，也要把光标移到筛选词末尾且不重开宿主菜单。
    input.setSelectionRange(1, 1);
    input.click();
    await waitForSync();
    expect(input.value).toBe('sego');
    expect(input.selectionStart).toBe(4);
    expect(input.selectionEnd).toBe(4);
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);
    expect(filterQueries.at(-1)).toBe('sego');

    clickKey(input, 'ArrowDown');
    expect(menu.querySelector('.b3-list-item--focus')?.textContent).toBe('HarmonyOS Sans SC');
    clickKey(input, 'ArrowDown');
    expect(menu.querySelector('.b3-list-item--focus')?.textContent).toBe('Segoe UI');
    clickKey(input, 'ArrowUp');
    expect(menu.querySelector('.b3-list-item--focus')?.textContent).toBe('HarmonyOS Sans SC');
    clickKey(input, 'Enter');
    expect(filterKeys).toEqual(['Enter']);
    expect(input.value).toBe('sego');

    clickKey(input, 'Escape');
    await waitForSync();
    expect(filterKeys.at(-1)).toBe('Escape');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.value).toBe('Segoe UI');
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(menu.classList.contains('theme-select-host-menu')).toBe(false);
    expect(document.activeElement).toBe(input);
  });

  it('未挂载普通 select 时字体框也有样式，首次编辑替换展示值，后续编辑保留光标和筛选结果', () => {
    document.body.innerHTML = `
      <div data-font-config-key="fontFamilies">
        <input id="editor.fontFamilies" class="b3-select" data-menu="true" readonly value="Arial, 宋体">
      </div>
      <div id="commonMenu" class="b3-menu fn__none" data-name="appearanceFontFamily-fontFamilies"></div>
    `;
    const input = document.querySelector<HTMLInputElement>('input')!;
    const menu = document.querySelector<HTMLElement>('#commonMenu')!;
    const queries: string[] = [];
    const chosen: string[] = [];
    const edit = (text: string, inputType = 'insertText') => {
      const init = { inputType, data: text, bubbles: true, cancelable: true };
      if (!input.dispatchEvent(new InputEvent('beforeinput', init))) return;
      input.setRangeText(text, input.selectionStart!, input.selectionEnd!, 'end');
      input.dispatchEvent(new InputEvent('input', init));
    };
    input.addEventListener('click', () => {
      menu.innerHTML = `
        <div class="b3-menu__filter">
          <div class="fn__flex">
            <input data-type="font-search" placeholder="搜索...">
            <button data-type="show-all-fonts">显示全部</button>
          </div>
          <div class="b3-list" data-type="available-fonts">
            <div class="b3-list-item">Arial</div>
            <div class="b3-list-item">宋体</div>
            <div class="b3-list-item">Mono</div>
          </div>
        </div>`;
      menu.classList.remove('fn__none');
      const filter = menu.querySelector('input')!;
      const showAll = menu.querySelector('button')!;
      showAll.addEventListener('click', () => showAll.remove());
      filter.addEventListener('input', () => {
        queries.push(filter.value);
        const list = menu.querySelector('.b3-list')!;
        list.scrollTop = 150;
        for (const row of list.children) row.classList.toggle('fn__none', !row.textContent?.includes(filter.value));
        list.querySelector('.b3-list-item:not(.fn__none)')?.classList.add('b3-list-item--focus');
      });
      filter.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') chosen.push(menu.querySelector('.b3-list-item--focus')!.textContent!);
        if (event.key === 'Escape') menu.classList.add('fn__none');
      });
      filter.focus();
    });
    mountHost();
    expect(document.getElementById('theme-select-style')).not.toBeNull();
    input.click();
    input.setSelectionRange(2, 2);
    edit('Mno', 'insertFromPaste');
    const outside = vi.fn();
    document.body.addEventListener('click', outside);
    menu.querySelector('button')!.click();
    document.body.removeEventListener('click', outside);
    expect(outside).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('Mno');
    expect(queries.at(-1)).toBe('Mno');
    expect(menu.querySelector('[role="status"]')?.textContent).toBeTruthy();
    key(input, 'Enter');
    expect(chosen).toEqual([]);
    input.setSelectionRange(1, 1);
    input.click();
    expect(input.selectionStart).toBe(3);
    expect(input.selectionEnd).toBe(3);
    input.setSelectionRange(1, 1);
    edit('o');
    expect(input.value).toBe('Mono');
    expect(input.selectionStart).toBe(2);
    expect(queries.at(-1)).toBe('Mono');
    expect(menu.querySelector('.b3-list')!.scrollTop).toBe(0);
    key(input, 'ArrowDown');
    expect(menu.querySelector('.b3-list-item--focus')?.textContent).toBe('Mono');
    key(input, 'Enter');
    expect(chosen).toEqual(['Mono']);
    input.value = 'Mono';
    expect(input.value).toBe('Mono');
    input.select();
    const count = queries.length;
    input.dispatchEvent(new CompositionEvent('compositionstart'));
    edit('song', 'insertCompositionText');
    expect(queries).toHaveLength(count);
    input.select();
    edit('宋', 'insertCompositionText');
    input.dispatchEvent(new CompositionEvent('compositionend', { data: '宋' }));
    expect(queries.slice(count)).toEqual(['宋']);
    expect(menu.querySelector('.b3-list-item--focus')).toBeNull();
    expect(menu.querySelector('.b3-list-item:not(.fn__none)')?.classList.contains('theme-select-host-first')).toBe(
      true
    );
    expect(menu.querySelector('.b3-list-item:not(.fn__none)')?.classList.contains('theme-select-host-last')).toBe(true);
    key(input, 'Enter');
    expect(chosen).toEqual(['Mono', '宋体']);
    disposables.clear();
    expect(input.value).toBe('Mono');
    expect(input.readOnly).toBe(true);
    expect(document.getElementById('theme-select-style')).toBeNull();
    expect(menu.querySelector('[role="status"]')).toBeNull();
    expect(menu.classList.contains('theme-select-host-menu')).toBe(false);
  });

  it('退格清空已选展示值，关闭后恢复，菜单移除后仍能重新打开', async () => {
    document.body.innerHTML = `
      <div data-font-config-key="codeFontFamilies">
        <input class="b3-select" data-menu="true" readonly value="JetBrains Mono">
      </div>`;
    const input = document.querySelector<HTMLInputElement>('input')!;
    input.addEventListener('click', () => {
      const menu = document.createElement('div');
      menu.className = 'b3-menu';
      menu.dataset.name = 'appearanceFontFamily-codeFontFamilies';
      menu.innerHTML = '<input data-type="font-search" placeholder="搜索..."><div class="b3-list"></div>';
      document.body.append(menu);
      menu.querySelector('input')!.focus();
    });
    mountHost();
    input.click();
    input.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true }));
    input.setRangeText('', input.selectionStart!, input.selectionEnd!, 'end');
    input.dispatchEvent(new InputEvent('input', { inputType: 'deleteContentBackward', bubbles: true }));
    expect(input.value).toBe('');
    expect(input.placeholder).toBe('搜索...');
    typeInto(input, 'Sans');
    expect(document.querySelector<HTMLInputElement>('[data-type="font-search"]')!.value).toBe('Sans');
    document.querySelector('.b3-menu')!.remove();
    await waitForSync();
    expect(input.value).toBe('JetBrains Mono');
    expect(input.placeholder).toBe('');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    input.click();
    expect(document.querySelector('.theme-select-host-menu')).not.toBeNull();
  });

  it('编辑器内联字体选择器支持未聚焦先输入再打开菜单，并尊重宿主已有值', async () => {
    document.body.innerHTML = `
      <div class="protyle-font">
        <input id="inline-font" class="b3-select fn__flex-center fn__size96" data-type="fontFamilyMenu" data-menu="true" type="text" value="HarmonyOS Sans SC" readonly aria-expanded="false">
      </div>
      <div id="commonMenu" class="b3-menu fn__none"></div>
    `;
    const input = document.querySelector<HTMLInputElement>('#inline-font')!;
    const menu = document.querySelector<HTMLElement>('#commonMenu')!;
    let filter: HTMLInputElement | null = null;
    const closeMenu = () => {
      input.setAttribute('aria-expanded', 'false');
      menu.classList.add('fn__none');
    };
    input.parentElement!.addEventListener('click', async (event) => {
      if (!(event.target as Element).closest('[data-type="fontFamilyMenu"]')) return;
      await Promise.resolve();
      input.value = 'HarmonyOS Sans SC';
      input.setAttribute('aria-expanded', 'true');
      menu.classList.remove('fn__none');
      menu.innerHTML = `
        <div class="b3-menu__filter"><div class="fn__flex"><input data-type="font-family-search"></div></div>
        <div data-type="font-family-list"></div>
      `;
      filter = menu.querySelector<HTMLInputElement>('[data-type="font-family-search"]')!;
      filter.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') closeMenu();
        if (event.key === 'Enter') input.value = 'Arial';
      });
      filter.focus();
    });
    mountHost();
    await waitForSync();

    input.focus();
    typeInto(input, 'arial');
    await waitForSync();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.value).toBe('arial');
    expect(input.hasAttribute('placeholder')).toBe(false);
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);
    expect(menu.querySelector<HTMLInputElement>('[data-type="font-family-search"]')!.value).toBe('arial');

    clickKey(input, 'Escape');
    await waitForSync();
    expect(input.value).toBe('HarmonyOS Sans SC');
    expect(menu.classList.contains('theme-select-host-menu')).toBe(false);
  });

  it('全屏底部菜单保留宿主搜索框的输入焦点，原字段显示已选字体', async () => {
    document.body.innerHTML = `
      <div data-font-config-key="fontFamilies">
        <input class="b3-select" data-menu="true" readonly value="Mono">
      </div>
      <div class="b3-menu b3-menu--fullscreen b3-menu--sheet" data-name="appearanceFontFamily-fontFamilies">
        <input data-type="font-search"><div class="b3-list"></div>
      </div>`;
    const trigger = document.querySelector<HTMLInputElement>('.b3-select')!;
    const filter = document.querySelector<HTMLInputElement>('[data-type="font-search"]')!;
    mountHost();
    filter.focus();
    typeInto(filter, '宋体');
    await waitForSync();
    expect(document.activeElement).toBe(filter);
    expect(filter.value).toBe('宋体');
    expect(trigger.value).toBe('Mono');
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
  });

  it('宿主异步打开菜单但不主动聚焦筛选框时也能接管输入', async () => {
    document.body.innerHTML = `
      <div class="config-item" data-font-config-key="editor.fontFamilies">
        <input id="editor.fontFamilies" class="b3-select fn__flex-center fn__size200" data-menu="true" readonly value="HarmonyOS Sans SC">
      </div>
      <div id="commonMenu" class="b3-menu fn__none"></div>
    `;
    const input = document.querySelector<HTMLInputElement>('[id="editor.fontFamilies"]')!;
    const menu = document.querySelector<HTMLElement>('#commonMenu')!;
    input.addEventListener('click', async () => {
      await Promise.resolve();
      menu.dataset.name = 'appearanceFontFamily-editor.fontFamilies';
      menu.classList.remove('fn__none');
      menu.innerHTML = `
        <div class="b3-menu__filter"><div class="fn__flex"><input data-type="font-search"></div></div>
      `;
    });
    mountHost();
    await waitForSync();

    input.focus();
    expect(input.selectionStart).toBe('HarmonyOS Sans SC'.length);
    expect(input.selectionEnd).toBe('HarmonyOS Sans SC'.length);
    input.click();
    await waitForSync();
    await waitForSync();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.value).toBe('HarmonyOS Sans SC');
    expect(input.hasAttribute('placeholder')).toBe(false);
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);

    typeInto(input, 'sans');
    const filter = menu.querySelector<HTMLInputElement>('[data-type="font-search"]')!;
    expect(filter.value).toBe('sans');

    menu.classList.add('fn__none');
    await waitForSync();
    expect(input.value).toBe('HarmonyOS Sans SC');
    expect(menu.classList.contains('theme-select-host-menu')).toBe(false);
  });
});
