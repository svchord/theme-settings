import { afterEach, describe, expect, it, vi } from 'vitest';
import { mountSelect, selectFeature, type SelectHandle } from '@/features/select';
import { mountMenuPopups } from '@/features/menu-popup';
import { DisposableStore } from '@/lifecycle';
import { flushMicrotasks, nextFrame } from '../helpers/dom';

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

function key(target: Element, name: string, init: KeyboardEventInit = {}) {
  return target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }));
}

const nativeInputValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!;

function typeInto(input: HTMLInputElement, value: string) {
  nativeInputValue.set!.call(input, value);
  input.setSelectionRange(value.length, value.length);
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
    document.body.className = '';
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
    expect(menu.parentElement).toBe(document.body);
    expect(menu.style.getPropertyValue('--ts-select-menu-group-bg')).toBe('');
    expect(Array.from(menu.querySelectorAll('.theme-select-menu__group-label'), (el) => el.textContent)).toEqual([
      '跟随色相',
      '预设',
    ]);
    const options = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="option"]'));
    expect(options.map((option) => option.dataset.value)).toEqual(['tonal-spot', 'expressive', 'gm3']);
    expect(options.map((option) => option.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    expect(handle.trigger.getAttribute('role')).toBe('combobox');
    const ids = options.map((option) => option.id);
    expect(ids.every(Boolean)).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
    expect(document.activeElement).toBe(handle.trigger);
    expect(handle.trigger.getAttribute('aria-activedescendant')).toBe(options[0]!.id);

    key(handle.trigger, 'ArrowDown');
    expect(document.activeElement).toBe(handle.trigger);
    expect(handle.trigger.getAttribute('aria-activedescendant')).toBe(options[1]!.id);
    expect(options[1]!.classList.contains('theme-select-menu__item--active')).toBe(true);
    expect(options[0]!.classList.contains('theme-select-menu__item--active')).toBe(false);
    expect(options.map((option) => option.getAttribute('aria-selected'))).toEqual(['true', 'false', 'false']);
    key(handle.trigger, 'End');
    expect(document.activeElement).toBe(handle.trigger);
    expect(handle.trigger.getAttribute('aria-activedescendant')).toBe(options[2]!.id);
    key(handle.trigger, 'ArrowDown');
    expect(document.activeElement).toBe(handle.trigger);
    expect(handle.trigger.getAttribute('aria-activedescendant')).toBe(options[0]!.id);
    key(handle.trigger, 'ArrowUp');
    expect(document.activeElement).toBe(handle.trigger);
    expect(handle.trigger.getAttribute('aria-activedescendant')).toBe(options[2]!.id);
    key(handle.trigger, 'Home');
    expect(document.activeElement).toBe(handle.trigger);
    expect(handle.trigger.getAttribute('aria-activedescendant')).toBe(options[0]!.id);

    key(handle.trigger, 'Escape');
    expect(document.querySelector('.theme-select-menu')).toBeNull();
    expect(document.activeElement).toBe(handle.trigger);
    expect(handle.trigger.getAttribute('aria-expanded')).toBe('false');
    expect(handle.trigger.getAttribute('aria-activedescendant')).toBeNull();

    handle.trigger.click();
    expect(document.querySelector('.theme-select-menu')).not.toBeNull();
    expect(document.activeElement).toBe(handle.trigger);
    key(handle.trigger, 'Tab');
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

  it('field 排版移动端保持 Figma 16/24 与 11/16，桌面端值对齐普通 select 13/20、label 小一档 10/14', () => {
    const handle = mountHandle({
      variant: 'field',
      label: '配色风格',
      value: 'tonal-spot',
      options: [{ value: 'tonal-spot', label: '柔和' }],
      onChange: vi.fn(),
    });
    document.body.append(handle.trigger);
    const label = handle.trigger.querySelector<HTMLElement>('.theme-select-trigger__label')!;
    const value = handle.trigger.querySelector<HTMLElement>('.theme-select-trigger__value')!;
    const arrow = handle.trigger.querySelector<HTMLElement>('.theme-select-trigger__arrow')!;
    const arrowSvg = arrow.querySelector<SVGElement>('svg')!;

    expect(getComputedStyle(label).fontSize).toBe('11px');
    expect(getComputedStyle(label).lineHeight).toBe('16px');
    expect(getComputedStyle(value).fontSize).toBe('16px');
    expect(getComputedStyle(value).lineHeight).toBe('24px');
    expect(getComputedStyle(handle.trigger).minHeight).toBe('56px');
    expect(getComputedStyle(handle.trigger).borderRadius).toBe('12px');
    expect(getComputedStyle(arrow).width).toBe('24px');
    expect(getComputedStyle(arrow).height).toBe('24px');

    document.body.className = 'body--windows';
    expect(getComputedStyle(label).fontSize).toBe('10px');
    expect(getComputedStyle(label).lineHeight).toBe('14px');
    expect(getComputedStyle(value).fontSize).toBe('13px');
    expect(getComputedStyle(value).lineHeight).toBe('20px');
    expect(getComputedStyle(handle.trigger).minHeight).toBe('50px');
    expect(getComputedStyle(handle.trigger).borderRadius).toBe('8px');
    expect(getComputedStyle(arrow).width).toBe('12px');
    expect(getComputedStyle(arrow).height).toBe('7.4px');
    expect(getComputedStyle(arrowSvg).width).toBe('12px');
    expect(getComputedStyle(arrowSvg).height).toBe('7.4px');
  });

  it('菜单圆角以 select 为基准分档：未选中 < 选中 < 菜单，桌面与移动端各一档', () => {
    const handle = mountHandle({
      variant: 'field',
      label: '配色风格',
      value: 'a',
      options: [
        { value: 'a', label: 'A', group: '分组' },
        { value: 'b', label: 'B', group: '分组' },
      ],
      onChange: vi.fn(),
    });
    document.body.append(handle.trigger);
    handle.trigger.click();
    const menu = document.querySelector<HTMLElement>('.theme-select-menu')!;
    const group = menu.querySelector<HTMLElement>('.theme-select-menu__group')!;
    const options = Array.from(menu.querySelectorAll<HTMLButtonElement>('[role="option"]'));

    // jsdom 默认无平台类，按移动端档位解析：Figma 普通/分组菜单未选中项保持 4px。
    expect(getComputedStyle(group).borderRadius).toBe('16px');
    expect(options.map((option) => getComputedStyle(option).borderRadius)).toEqual(['12px', '4px']);
    expect(getComputedStyle(options[0]!).minHeight).toBe('48px');

    document.body.className = 'body--windows';
    expect(getComputedStyle(group).borderRadius).toBe('12px');
    expect(options.map((option) => getComputedStyle(option).borderRadius)).toEqual(['8px', '4px']);
    expect(getComputedStyle(options[0]!).minHeight).toBe('36px');
  });

  it('未选中菜单项不预留勾选槽，选中项在行内展开 20px 图标 + 8px 间距并淡入', () => {
    const handle = mountHandle({
      variant: 'field',
      label: '配色风格',
      value: 'a',
      options: [
        { value: 'a', label: 'A', group: '分组' },
        { value: 'b', label: 'B', group: '分组' },
      ],
      onChange: vi.fn(),
    });
    document.body.append(handle.trigger);
    handle.trigger.click();
    const options = Array.from(document.querySelectorAll<HTMLButtonElement>('.theme-select-menu [role="option"]'));
    const checks = options.map((option) => option.querySelector<HTMLElement>('.theme-select-menu__check')!);
    expect(options.map((option) => getComputedStyle(option).paddingLeft)).toEqual(['12px', '12px']);
    expect(checks.map((check) => getComputedStyle(check).width)).toEqual(['28px', '0px']);
    expect(checks.map((check) => getComputedStyle(check).opacity)).toEqual(['1', '0']);

    handle.update({ value: 'b' });
    expect(options.map((option) => option.getAttribute('aria-selected'))).toEqual(['false', 'true']);
    expect(checks.map((check) => getComputedStyle(check).width)).toEqual(['0px', '28px']);
    expect(checks.map((check) => getComputedStyle(check).opacity)).toEqual(['0', '1']);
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

    document.body.className = 'body--windows';
    expect(getComputedStyle(handle.trigger).paddingLeft).toBe('16px');
    expect(getComputedStyle(handle.trigger).paddingRight).toBe('36px');
    expect(getComputedStyle(handle.trigger).height).toBe('36px');
    expect(getComputedStyle(handle.trigger).borderRadius).toBe('8px');
    const arrow = handle.trigger.querySelector<HTMLElement>('.theme-select-trigger__arrow')!;
    const arrowSvg = arrow.querySelector<SVGElement>('svg')!;
    expect(getComputedStyle(arrow).width).toBe('12px');
    expect(getComputedStyle(arrow).height).toBe('7.4px');
    expect(getComputedStyle(arrow).right).toBe('16px');
    expect(getComputedStyle(arrowSvg).width).toBe('12px');
    expect(getComputedStyle(arrowSvg).height).toBe('7.4px');
    expect(getComputedStyle(arrowSvg).display).not.toBe('none');

    document.body.className = 'body--android';
    expect(getComputedStyle(handle.trigger).paddingLeft).toBe('16px');
    expect(getComputedStyle(handle.trigger).paddingRight).toBe('16px');
    expect(getComputedStyle(handle.trigger).height).toBe('40px');
    expect(getComputedStyle(handle.trigger).borderRadius).toBe('12px');
    expect(getComputedStyle(arrow).width).toBe('24px');
    expect(getComputedStyle(arrow).height).toBe('24px');
    expect(getComputedStyle(arrowSvg).width).toBe('12px');
    expect(getComputedStyle(arrowSvg).height).toBe('7.4px');
    document.body.className = '';

    handle.trigger.click();
    const menu = document.querySelector<HTMLElement>('.theme-select-menu')!;
    expect(menu.style.getPropertyValue('--ts-select-menu-group-bg')).toBe('#f8fafd');
    expect(menu.style.getPropertyValue('--ts-select-menu-selected-bg')).toBe('#ffd8e4');
    const disabledOption = menu.querySelector<HTMLButtonElement>('[data-value="b"]')!;
    expect(disabledOption.disabled).toBe(true);
    // 禁用项不能通过方向键高亮，也不能触发选择。
    expect(document.activeElement).toBe(handle.trigger);
    key(handle.trigger, 'ArrowDown');
    expect(document.activeElement).toBe(handle.trigger);
    expect(handle.trigger.getAttribute('aria-activedescendant')).toBe(
      menu.querySelector<HTMLButtonElement>('[data-value="a"]')!.id
    );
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

  it('菜单打开时 Enter 与 Space 各只触发一次选择并归还焦点', () => {
    const changes: string[] = [];
    const handle = mountHandle({
      value: 'a',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
        { value: 'c', label: 'C' },
      ],
      onChange: (next) => changes.push(next),
    });
    document.body.append(handle.trigger);

    handle.trigger.click();
    const options = Array.from(document.querySelectorAll<HTMLButtonElement>('.theme-select-menu [role="option"]'));
    expect(document.activeElement).toBe(handle.trigger);
    expect(handle.trigger.getAttribute('aria-activedescendant')).toBe(options[0]!.id);

    key(handle.trigger, 'ArrowDown');
    expect(handle.trigger.getAttribute('aria-activedescendant')).toBe(options[1]!.id);
    expect(key(handle.trigger, 'Enter')).toBe(false);
    expect(changes).toEqual(['b']);
    expect(document.querySelector('.theme-select-menu')).toBeNull();
    expect(handle.trigger.getAttribute('aria-expanded')).toBe('false');
    expect(handle.trigger.getAttribute('aria-activedescendant')).toBeNull();
    expect(document.activeElement).toBe(handle.trigger);

    handle.trigger.click();
    const reopened = Array.from(document.querySelectorAll<HTMLButtonElement>('.theme-select-menu [role="option"]'));
    key(handle.trigger, 'ArrowDown');
    expect(handle.trigger.getAttribute('aria-activedescendant')).toBe(reopened[2]!.id);
    expect(key(handle.trigger, ' ')).toBe(false);
    expect(changes).toEqual(['b', 'c']);
    expect(document.querySelector('.theme-select-menu')).toBeNull();
    expect(handle.trigger.getAttribute('aria-activedescendant')).toBeNull();
    expect(document.activeElement).toBe(handle.trigger);
  });

  it('菜单项 pointerdown/mousedown 不抢焦点，pointerenter 同步 aria-activedescendant 但不画键盘高亮', () => {
    const handle = mountHandle({
      value: 'a',
      options: [
        { value: 'a', label: 'A' },
        { value: 'b', label: 'B' },
      ],
      onChange: vi.fn(),
    });
    document.body.append(handle.trigger);
    handle.trigger.click();

    const itemB = document.querySelector<HTMLButtonElement>('.theme-select-menu [data-value="b"]')!;
    itemB.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
    expect(handle.trigger.getAttribute('aria-activedescendant')).toBe(itemB.id);
    expect(itemB.classList.contains('theme-select-menu__item--active')).toBe(false);

    const pointerDown = new PointerEvent('pointerdown', { bubbles: true, cancelable: true });
    itemB.dispatchEvent(pointerDown);
    expect(pointerDown.defaultPrevented).toBe(true);
    const mouseDown = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    itemB.dispatchEvent(mouseDown);
    expect(mouseDown.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(handle.trigger);
    expect(document.querySelector('.theme-select-menu')).not.toBeNull();

    itemB.click();
    expect(handle.trigger.querySelector('.theme-select-trigger__value')?.textContent).toBe('B');
    expect(document.querySelector('.theme-select-menu')).toBeNull();
    expect(document.activeElement).toBe(handle.trigger);
  });
});

describe('selectFeature（宿主 .b3-select 替换）', () => {
  afterEach(() => {
    disposables.clear();
    document.body.replaceChildren();
    vi.restoreAllMocks();
  });

  it('替换单值 select，祖先事件委托只收一次冒泡 input/change，并同步禁用、隐藏和程序化赋值', async () => {
    document.body.innerHTML = `
      <div id="wrap">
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
        <div><select id="multi" class="b3-select" multiple><option value="x">X</option></select></div>
        <div><select id="size-list" class="b3-select" size="3"><option value="s">S</option></select></div>
        <select class="other"><option value="o">O</option></select>
      </div>
    `;
    const wrap = document.getElementById('wrap')!;
    const select = document.querySelector<HTMLSelectElement>('#sort')!;
    const multi = document.getElementById('multi') as HTMLSelectElement;
    const sizeList = document.getElementById('size-list') as HTMLSelectElement;
    const events: Array<{ type: string; target: EventTarget | null; value: string }> = [];
    for (const type of ['input', 'change']) {
      wrap.addEventListener(type, (event) => {
        events.push({
          type: event.type,
          target: event.target,
          value: (event.target as HTMLSelectElement).value,
        });
      });
    }
    mountHost();

    const trigger = document.querySelector<HTMLButtonElement>('.theme-select-trigger')!;
    expect(select.classList.contains('theme-select-native')).toBe(true);
    expect(trigger).not.toBeNull();
    expect(trigger.previousElementSibling).toBe(select);
    expect(trigger.className).toContain('fn__size200');
    expect(trigger.className).not.toContain('b3-select');
    expect(trigger.getAttribute('aria-label')).toBe('排序方式');
    expect(trigger.textContent).toBe('最近查看');

    // multiple 与单选 size>1 拆成两个独立样本：均不增强且未隐藏
    expect(multi.multiple).toBe(true);
    expect(sizeList.multiple).toBe(false);
    expect(sizeList.size).toBeGreaterThan(1);
    for (const skipped of [multi, sizeList]) {
      expect(skipped.classList.contains('theme-select-native')).toBe(false);
      expect(skipped.hidden).toBe(false);
      expect(getComputedStyle(skipped).display).not.toBe('none');
      expect(skipped.parentElement!.querySelector('.theme-select-trigger')).toBeNull();
    }
    expect(document.querySelectorAll('.theme-select-trigger')).toHaveLength(1);

    trigger.click();
    expect(Array.from(document.querySelectorAll('.theme-select-menu__group-label'), (el) => el.textContent)).toEqual([
      '常用',
    ]);
    document.querySelector<HTMLButtonElement>('.theme-select-menu [data-value="updated"]')!.click();
    expect(select.value).toBe('updated');
    expect(events.map((e) => e.type)).toEqual(['input', 'change']);
    expect(events.every((e) => e.target === select)).toBe(true);
    expect(events.map((e) => e.value)).toEqual(['updated', 'updated']);
    expect(trigger.textContent).toBe('更新时间');

    select.append(new Option('最新修改', 'latest'));
    await flushMicrotasks();
    trigger.click();
    expect(document.querySelector('.theme-select-menu [data-value="latest"]')).not.toBeNull();
    document.querySelector<HTMLButtonElement>('.theme-select-menu [data-value="latest"]')!.click();
    expect(select.value).toBe('latest');
    expect(events.map((e) => e.type)).toEqual(['input', 'change', 'input', 'change']);
    expect(events.every((e) => e.target === select)).toBe(true);
    expect(events.map((e) => e.value)).toEqual(['updated', 'updated', 'latest', 'latest']);
    expect(trigger.textContent).toBe('最新修改');

    select.disabled = true;
    await flushMicrotasks();
    expect(trigger.disabled).toBe(true);
    select.disabled = false;
    select.classList.add('fn__none');
    await flushMicrotasks();
    expect(trigger.hidden).toBe(true);
    expect(trigger.classList.contains('fn__none')).toBe(true);
    select.classList.remove('fn__none');
    await flushMicrotasks();
    expect(trigger.hidden).toBe(false);

    // 宿主直接写 value 不派发事件时，打开前同步当前值。
    select.value = 'created';
    trigger.click();
    expect(trigger.textContent).toBe('创建时间');
    const selected = document.querySelector<HTMLButtonElement>('.theme-select-menu [aria-selected="true"]');
    expect(selected?.dataset.value).toBe('created');
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute('aria-activedescendant')).toBe(selected?.id);
    key(trigger, 'Escape');
    expect(document.querySelector('.theme-select-menu')).toBeNull();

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
    select.innerHTML =
      '<option value="a">A</option><option value="b" disabled>B</option><option value="c" hidden>隐藏项</option>';
    document.body.append(select);
    await flushMicrotasks();

    const trigger = document.querySelector<HTMLButtonElement>('.theme-select-trigger')!;
    expect(trigger).not.toBeNull();
    expect(trigger.className).toContain('fn__block');
    trigger.click();
    const options = Array.from(document.querySelectorAll<HTMLButtonElement>('.theme-select-menu [role="option"]'));
    expect(options.map((option) => [option.dataset.value, option.disabled])).toEqual([
      ['a', false],
      ['b', true],
    ]);
    expect(document.querySelector('.theme-select-menu [data-value="c"]')).toBeNull();
    expect(document.querySelector('.theme-select-menu')?.textContent).not.toContain('隐藏项');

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
    await flushMicrotasks();

    const wrapper = input.parentElement!;
    expect(wrapper.classList.contains('theme-select-host-field')).toBe(true);
    expect(wrapper.parentElement).toBe(host);
    expect(wrapper.querySelector('.theme-select-trigger__arrow svg')).not.toBeNull();
    expect(input.value).toBe('HarmonyOS Sans SC');
    expect(document.querySelectorAll('.theme-select-host-field')).toHaveLength(1);
    document.body.className = 'body--windows';
    expect(getComputedStyle(input).paddingRight).toBe('36px');
    const hostArrow = wrapper.querySelector<HTMLElement>('.theme-select-trigger__arrow')!;
    const hostArrowSvg = hostArrow.querySelector<SVGElement>('svg')!;
    expect(getComputedStyle(hostArrow).width).toBe('12px');
    expect(getComputedStyle(hostArrow).height).toBe('7.4px');
    expect(getComputedStyle(hostArrow).right).toBe('16px');
    expect(getComputedStyle(hostArrowSvg).width).toBe('12px');
    expect(getComputedStyle(hostArrowSvg).height).toBe('7.4px');
    expect(getComputedStyle(hostArrowSvg).display).not.toBe('none');

    document.body.className = 'body--android';
    expect(getComputedStyle(input).paddingRight).toBe('56px');
    expect(getComputedStyle(hostArrow).width).toBe('24px');
    expect(getComputedStyle(hostArrow).height).toBe('24px');
    expect(getComputedStyle(hostArrowSvg).width).toBe('12px');
    expect(getComputedStyle(hostArrowSvg).height).toBe('7.4px');
    document.body.className = '';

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
    await flushMicrotasks();

    const wrapper = input.parentElement!;
    expect(wrapper.parentElement).toBe(host);
    expect(wrapper.classList.contains('theme-select-host-field--editable')).toBe(true);
    expect(input.hasAttribute('readonly')).toBe(false);
    expect(input.getAttribute('role')).toBe('combobox');
    expect(input.getAttribute('aria-expanded')).toBe('false');

    input.click();
    await flushMicrotasks();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.value).toBe('HarmonyOS Sans SC, Segoe UI, ');
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(menu.querySelector('.b3-list-item--focus')).toBeNull();
    expect(menu.querySelector('.b3-list-item:first-child')?.classList.contains('theme-select-host-first')).toBe(true);
    expect(menu.querySelector('.b3-list-item:last-child')?.classList.contains('theme-select-host-last')).toBe(true);
    expect(input.hasAttribute('placeholder')).toBe(false);
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);
    expect(menu.style.getPropertyValue('--theme-select-host-menu-min-width')).toBe('');
    expect(filterQueries).toEqual([]);

    // 菜单已开时再点触发字段：不触发宿主二次 toggle，光标移到末尾并保持菜单打开。
    input.setSelectionRange(0, 0);
    input.click();
    await flushMicrotasks();
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);
    expect(input.value).toBe('HarmonyOS Sans SC, Segoe UI, ');
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);

    // 输入作为当前逗号 token 的筛选词，保留前面的已选字体。
    const prefix = 'HarmonyOS Sans SC, Segoe UI, ';
    typeInto(input, `${prefix}s`);
    expect(input.value).toBe(`${prefix}s`);
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(filterQueries.at(-1)).toBe('s');
    expect(menu.querySelector('.b3-list-item--focus')).toBeNull();

    typeInto(input, `${prefix}sego`);
    expect(input.value).toBe(`${prefix}sego`);
    expect(menu.querySelector<HTMLInputElement>('[data-type="font-search"]')!.value).toBe('sego');
    expect(filterQueries.at(-1)).toBe('sego');
    expect(menu.querySelector('.b3-list-item--focus')).toBeNull();

    // 已有筛选词时再次点击触发字段，也要把光标移到末尾且不重开宿主菜单。
    input.setSelectionRange(1, 1);
    input.click();
    await flushMicrotasks();
    expect(input.value).toBe(`${prefix}sego`);
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);
    expect(filterQueries.at(-1)).toBe('sego');

    clickKey(input, 'ArrowDown');
    expect(menu.querySelector('.b3-list-item--focus')?.textContent).toBe('Segoe UI');
    expect(menu.querySelector('.b3-list-item:not(.fn__none)')?.textContent).toBe('Segoe UI');
    clickKey(input, 'ArrowDown');
    expect(menu.querySelector('.b3-list-item--focus')?.textContent).toBe('Segoe UI');
    clickKey(input, 'ArrowUp');
    expect(menu.querySelector('.b3-list-item--focus')?.textContent).toBe('Segoe UI');
    clickKey(input, 'Enter');
    expect(filterKeys).toEqual(['Enter']);
    expect(input.value).toBe('Segoe UI, ');
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(filterQueries.at(-1)).toBe('');

    clickKey(input, 'Escape');
    await flushMicrotasks();
    expect(filterKeys.at(-1)).toBe('Escape');
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(input.value).toBe('Segoe UI');
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(menu.classList.contains('theme-select-host-menu')).toBe(false);
    expect(document.activeElement).toBe(input);
  });

  it('未挂载普通 select 时字体框按逗号 token 筛选并保留已选字体', () => {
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
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('Arial, 宋体, ');
    expect(input.selectionStart).toBe(input.value.length);
    expect(queries).toEqual([]);

    const outside = vi.fn();
    document.body.addEventListener('click', outside);
    menu.querySelector('button')!.click();
    document.body.removeEventListener('click', outside);
    expect(outside).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
    expect(input.value).toBe('Arial, 宋体, ');

    edit('Mno', 'insertFromPaste');
    expect(input.value).toBe('Arial, 宋体, Mno');
    expect(queries.at(-1)).toBe('Mno');
    expect(menu.querySelector('[role="status"]')?.textContent).toBeTruthy();
    key(input, 'Enter');
    expect(chosen).toEqual([]);

    // 只替换光标所在的当前 token，并在筛选后清掉宿主默认焦点、重置滚动位置。
    const tokenStart = input.value.length - 'Mno'.length;
    input.setSelectionRange(tokenStart, input.value.length);
    edit('Mono');
    expect(input.value).toBe('Arial, 宋体, Mono');
    expect(input.selectionStart).toBe(input.value.length);
    expect(queries.at(-1)).toBe('Mono');
    expect(menu.querySelector('.b3-list')!.scrollTop).toBe(0);
    key(input, 'ArrowDown');
    expect(menu.querySelector('.b3-list-item--focus')?.textContent).toBe('Mono');
    key(input, 'Enter');
    expect(chosen).toEqual(['Mono']);

    // 宿主写回新的已选列表后补上继续输入用的 ", " 并清空筛选词。
    input.value = 'Mono';
    expect(input.value).toBe('Mono, ');
    expect(input.selectionStart).toBe(input.value.length);
    expect(queries.at(-1)).toBe('');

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

  it('筛选词保留已选 token，菜单移除后恢复最新已选值并可重新打开', async () => {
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
    expect(input.value).toBe('JetBrains Mono, ');
    typeInto(input, 'JetBrains Mono, Sans');
    expect(document.querySelector<HTMLInputElement>('[data-type="font-search"]')!.value).toBe('Sans');
    document.querySelector('.b3-menu')!.remove();
    await flushMicrotasks();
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
    await flushMicrotasks();

    input.focus();
    typeInto(input, 'arial');
    await flushMicrotasks();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.value).toBe('arial');
    expect(input.hasAttribute('placeholder')).toBe(false);
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);
    expect(menu.querySelector<HTMLInputElement>('[data-type="font-family-search"]')!.value).toBe('arial');

    clickKey(input, 'Escape');
    await flushMicrotasks();
    expect(input.value).toBe('HarmonyOS Sans SC');
    expect(menu.classList.contains('theme-select-host-menu')).toBe(false);
  });

  it('筛选后勾选或取消字体时更新输入框已选列表并清空筛选', async () => {
    document.body.innerHTML = `
      <div data-font-config-key="globalFontFamilies">
        <input id="font-pick" class="b3-select" data-menu="true" readonly value="HarmonyOS Sans SC, Segoe UI">
      </div>
      <div id="commonMenu" class="b3-menu fn__none"></div>`;
    const input = document.querySelector<HTMLInputElement>('#font-pick')!;
    const menu = document.querySelector<HTMLElement>('#commonMenu')!;
    const selected = ['HarmonyOS Sans SC', 'Segoe UI'];
    const queries: string[] = [];
    input.addEventListener('click', () => {
      menu.dataset.name = 'appearanceFontFamily-globalFontFamilies';
      menu.classList.remove('fn__none');
      menu.innerHTML = `
        <div class="b3-menu__filter"><input data-type="font-search"></div>
        <div class="b3-list">
          <div class="b3-list-item">Arial</div>
          <div class="b3-list-item">Agency FB</div>
        </div>`;
      const filter = menu.querySelector<HTMLInputElement>('[data-type="font-search"]')!;
      filter.addEventListener('input', () => {
        queries.push(filter.value);
        for (const row of menu.querySelectorAll('.b3-list-item')) {
          row.classList.toggle('fn__none', !row.textContent?.includes(filter.value));
        }
      });
      for (const row of menu.querySelectorAll('.b3-list-item')) {
        row.addEventListener('click', () => {
          const name = row.textContent!;
          const index = selected.indexOf(name);
          if (index >= 0) selected.splice(index, 1);
          else selected.push(name);
          input.value = selected.join(', ');
        });
      }
      filter.focus();
    });
    mountHost();
    await flushMicrotasks();

    let scrollLeft = 0;
    Object.defineProperty(input, 'scrollWidth', { configurable: true, value: 420 });
    Object.defineProperty(input, 'scrollLeft', {
      configurable: true,
      get: () => scrollLeft,
      set: (value: number) => {
        scrollLeft = value;
      },
    });

    input.click();
    await flushMicrotasks();
    expect(input.value).toBe('HarmonyOS Sans SC, Segoe UI, ');
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(input.scrollLeft).toBe(420);
    expect(menu.style.getPropertyValue('--theme-select-host-menu-max-height')).toBe('276px');

    input.setSelectionRange(0, 0);
    input.scrollLeft = 0;
    input.click();
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(input.value).toBe('HarmonyOS Sans SC, Segoe UI, ');
    expect(input.scrollLeft).toBe(420);

    typeInto(input, 'HarmonyOS Sans SC, Segoe UI, Arial');
    expect(input.value).toBe('HarmonyOS Sans SC, Segoe UI, Arial');
    const filter = menu.querySelector<HTMLInputElement>('[data-type="font-search"]')!;
    expect(filter.value).toBe('Arial');

    input.scrollLeft = 0;
    menu.querySelector<HTMLElement>('.b3-list-item')!.click();
    expect(input.value).toBe('HarmonyOS Sans SC, Segoe UI, Arial, ');
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(input.scrollLeft).toBe(420);
    expect(filter.value).toBe('');
    expect(queries.at(-1)).toBe('');
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);
    expect(Array.from(menu.querySelectorAll('.b3-list-item')).every((row) => !row.classList.contains('fn__none'))).toBe(
      true
    );

    input.scrollLeft = 0;
    menu.querySelector<HTMLElement>('.b3-list-item')!.click();
    expect(input.value).toBe('HarmonyOS Sans SC, Segoe UI, ');
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(input.scrollLeft).toBe(420);

    input.setSelectionRange(0, 0);
    input.scrollLeft = 0;
    input.click();
    expect(input.selectionStart).toBe(input.value.length);
    expect(input.selectionEnd).toBe(input.value.length);
    expect(input.scrollLeft).toBe(420);
  });

  it('字体筛选按字体名匹配，不被宿主 dataset.search 的多语言样式关键词误导', async () => {
    document.body.innerHTML = `
      <div data-font-config-key="globalFontFamilies">
        <input id="font-filter" class="b3-select" data-menu="true" readonly value="HarmonyOS Sans SC, Segoe UI">
      </div>
      <div id="commonMenu" class="b3-menu fn__none"></div>`;
    const input = document.querySelector<HTMLInputElement>('#font-filter')!;
    const menu = document.querySelector<HTMLElement>('#commonMenu')!;
    input.addEventListener('click', () => {
      menu.dataset.name = 'appearanceFontFamily-globalFontFamilies';
      menu.classList.remove('fn__none');
      menu.innerHTML = `
        <div class="b3-menu__filter"><input data-type="font-search"></div>
        <div class="b3-list">
          <div class="b3-list-item"><span class="b3-menu__label" data-name="Agency FB" data-family="Agency FB" data-search="agency fb standard">Agency FB</span></div>
          <div class="b3-list-item"><span class="b3-menu__label" data-name="Times New Roman" data-family="Times New Roman" data-search="times new roman standard">Times New Roman</span></div>
          <div class="b3-list-item"><span class="b3-menu__label" data-name="Arial" data-family="Arial" data-search="arial normal standard">Arial</span></div>
          <div class="b3-list-item"><span class="b3-menu__label" data-name="宋体" data-family="SimSun" data-search="simsun 宋体 regular">宋体</span></div>
        </div>`;
      const filter = menu.querySelector<HTMLInputElement>('[data-type="font-search"]')!;
      filter.addEventListener('input', () => {
        const query = filter.value.trim().toLowerCase();
        for (const label of menu.querySelectorAll<HTMLElement>('.b3-menu__label')) {
          label.parentElement!.classList.toggle('fn__none', Boolean(query) && !label.dataset.search!.includes(query));
        }
      });
      filter.focus();
    });
    mountHost();

    input.click();
    const filter = menu.querySelector<HTMLInputElement>('[data-type="font-search"]')!;
    const visibleNames = () =>
      Array.from(menu.querySelectorAll<HTMLElement>('.b3-menu__label'))
        .filter((label) => !label.parentElement!.classList.contains('fn__none'))
        .map((label) => label.dataset.name);

    typeInto(input, 'HarmonyOS Sans SC, Segoe UI, t');
    expect(filter.value).toBe('t');
    expect(visibleNames()).toEqual(['Times New Roman']);

    typeInto(input, 'HarmonyOS Sans SC, Segoe UI, agency');
    expect(filter.value).toBe('agency');
    expect(visibleNames()).toEqual(['Agency FB']);

    typeInto(input, 'HarmonyOS Sans SC, Segoe UI, 宋体');
    expect(filter.value).toBe('宋体');
    expect(visibleNames()).toEqual(['宋体']);
  });

  it('勾选与取消字体后不会残留宿主默认的灰色焦点项，仅保留键盘导航焦点', async () => {
    document.body.innerHTML = `
      <div data-font-config-key="globalFontFamilies">
        <input id="font-focus" class="b3-select" data-menu="true" readonly value="HarmonyOS Sans SC, Segoe UI">
      </div>
      <div id="commonMenu" class="b3-menu fn__none"></div>`;
    const input = document.querySelector<HTMLInputElement>('#font-focus')!;
    const menu = document.querySelector<HTMLElement>('#commonMenu')!;
    const selected = ['HarmonyOS Sans SC', 'Segoe UI'];
    input.addEventListener('click', () => {
      menu.dataset.name = 'appearanceFontFamily-globalFontFamilies';
      menu.classList.remove('fn__none');
      menu.innerHTML = `
        <div class="b3-menu__filter"><input data-type="font-search"></div>
        <div class="b3-list">
          <div class="b3-list-item"><span class="b3-menu__label" data-name="HarmonyOS Sans SC">HarmonyOS Sans SC</span></div>
          <div class="b3-list-item"><span class="b3-menu__label" data-name="Segoe UI">Segoe UI</span></div>
          <div class="b3-list-item"><span class="b3-menu__label" data-name="Arial">Arial</span></div>
        </div>`;
      for (const row of menu.querySelectorAll<HTMLElement>('.b3-list-item')) {
        row.addEventListener('click', () => {
          const name = row.querySelector<HTMLElement>('.b3-menu__label')!.dataset.name!;
          const index = selected.indexOf(name);
          if (index >= 0) selected.splice(index, 1);
          else selected.push(name);
          row.classList.add('b3-list-item--focus');
          input.value = selected.join(', ');
          // 宿主异步 Jn 发现没有焦点项时，会再次给首项补灰底。
          queueMicrotask(() => {
            menu.querySelector('.b3-list-item:not(.fn__none)')?.classList.add('b3-list-item--focus');
          });
        });
      }
      menu.querySelector<HTMLInputElement>('[data-type="font-search"]')!.focus();
    });
    mountHost();

    input.click();
    const rows = Array.from(menu.querySelectorAll<HTMLElement>('.b3-list-item'));

    rows[2].click();
    await flushMicrotasks();
    expect(input.value).toBe('HarmonyOS Sans SC, Segoe UI, Arial, ');
    expect(menu.querySelector('.b3-list-item--focus')).toBeNull();

    rows[0].click();
    await flushMicrotasks();
    expect(input.value).toBe('Segoe UI, Arial, ');
    expect(menu.querySelector('.b3-list-item--focus')).toBeNull();

    clickKey(input, 'ArrowDown');
    await flushMicrotasks();
    expect(menu.querySelector('.b3-list-item--focus')?.textContent).toBe('HarmonyOS Sans SC');

    typeInto(input, 'Segoe UI, Aria');
    await flushMicrotasks();
    expect(menu.querySelector('.b3-list-item--focus')).toBeNull();
    expect(menu.querySelector('.b3-list-item:not(.fn__none)')?.textContent).toBe('Arial');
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
    await flushMicrotasks();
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
    await flushMicrotasks();

    input.focus();
    expect(input.selectionStart).toBe('HarmonyOS Sans SC'.length);
    expect(input.selectionEnd).toBe('HarmonyOS Sans SC'.length);
    input.click();
    await flushMicrotasks();
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(input.value).toBe('HarmonyOS Sans SC, ');
    expect(input.hasAttribute('placeholder')).toBe(false);
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);

    typeInto(input, 'sans');
    const filter = menu.querySelector<HTMLInputElement>('[data-type="font-search"]')!;
    expect(filter.value).toBe('sans');

    menu.classList.add('fn__none');
    await flushMicrotasks();
    expect(input.value).toBe('HarmonyOS Sans SC');
    expect(menu.classList.contains('theme-select-host-menu')).toBe(false);
  });

  it('筛选字段点击箭头图标可收起并再次展开，未选中项不预留勾选槽', async () => {
    document.body.innerHTML = `
      <div data-font-config-key="globalFontFamilies">
        <input id="font-arrow" class="b3-select fn__size200" data-menu="true" readonly value="HarmonyOS Sans SC">
      </div>
      <div id="commonMenu" class="b3-menu fn__none"></div>`;
    const input = document.querySelector<HTMLInputElement>('#font-arrow')!;
    const menu = document.querySelector<HTMLElement>('#commonMenu')!;
    const filterKeys: string[] = [];
    const openMenu = () => {
      menu.dataset.name = 'appearanceFontFamily-globalFontFamilies';
      menu.classList.remove('fn__none');
      menu.innerHTML = `
        <div class="b3-menu__filter"><div class="fn__flex"><input data-type="font-search"></div></div>
        <div class="b3-list">
          <div class="b3-list-item">
            <span class="b3-menu__label">HarmonyOS Sans SC</span>
            <span class="b3-menu__checked"></span>
          </div>
          <div class="b3-list-item"><span class="b3-menu__label">Segoe UI</span></div>
        </div>`;
      const filter = menu.querySelector<HTMLInputElement>('[data-type="font-search"]')!;
      filter.addEventListener('keydown', (event) => {
        filterKeys.push(event.key);
        if (event.key === 'Escape') menu.classList.add('fn__none');
      });
      filter.focus();
    };
    input.addEventListener('click', openMenu);
    mountHost();
    await flushMicrotasks();

    const wrapper = input.parentElement!;
    const arrow = wrapper.querySelector<HTMLElement>('.theme-select-trigger__arrow')!;
    Object.defineProperty(arrow, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({
        left: 180,
        top: 16,
        right: 192,
        bottom: 23.4,
        width: 12,
        height: 7.4,
        x: 180,
        y: 16,
        toJSON: () => ({}),
      }),
    });

    const clickArrow = () => {
      input.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 186, clientY: 20 }));
    };
    const clickText = () => {
      input.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 20, clientY: 20 }));
    };

    input.click();
    await flushMicrotasks();
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);

    clickArrow();
    expect(filterKeys).toEqual(['Escape']);
    await flushMicrotasks();
    expect(menu.classList.contains('theme-select-host-menu')).toBe(false);
    expect(input.getAttribute('aria-expanded')).toBe('false');

    clickArrow();
    await flushMicrotasks();
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);

    clickText();
    await flushMicrotasks();
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);

    await nextFrame();
    expect(menu.classList.contains('theme-select-host-menu--ready')).toBe(true);
    const rows = Array.from(menu.querySelectorAll<HTMLElement>('.b3-list-item'));
    const checked = rows.find((row) => row.querySelector('.b3-menu__checked'))!;
    const unchecked = rows.find((row) => !row.querySelector('.b3-menu__checked'))!;
    // 宿主勾选图标保留用于状态判断但视觉隐藏；选中项用前导槽 28px（行内 padding-left 12+28）+ ::after 裁切图标，未选中不占槽。
    const checkSlot = (row: HTMLElement) =>
      getComputedStyle(row).getPropertyValue('--theme-select-host-check-slot').trim();
    expect(getComputedStyle(checked.querySelector('.b3-menu__checked')!).display).toBe('none');
    expect(checkSlot(checked)).toBe('28px');
    expect(checkSlot(unchecked)).toBe('0px');
    expect(getComputedStyle(checked).paddingTop).toBe('12px');
    expect(getComputedStyle(unchecked).paddingTop).toBe('12px');

    // 宿主勾选/取消时会增删自己的 .b3-menu__checked；前导槽与图标随状态反向切换。
    checked.querySelector('.b3-menu__checked')!.remove();
    unchecked.insertAdjacentHTML('beforeend', '<svg class="b3-menu__checked"></svg>');
    await flushMicrotasks();
    expect(checkSlot(checked)).toBe('0px');
    expect(checkSlot(unchecked)).toBe('28px');

    document.body.className = 'body--windows';
    expect(checkSlot(checked)).toBe('0px');
    expect(checkSlot(unchecked)).toBe('28px');
    expect(getComputedStyle(checked).paddingTop).toBe('8px');
    expect(getComputedStyle(unchecked).paddingTop).toBe('8px');
    document.body.className = '';
  });

  it('菜单打开期间 tab 容器始终持有 activeElement，focusout 与 pointerup 不导致菜单关闭', async () => {
    document.body.innerHTML = `
      <div class="config__tab-container">
        <label><select id="m1" class="b3-select">
          <option value="a" selected>A</option>
          <option value="b">B</option>
        </select></label>
      </div>`;
    const tab = document.querySelector<HTMLElement>('.config__tab-container')!;
    mountHost();

    const trigger = document.querySelector<HTMLButtonElement>('.theme-select-trigger')!;
    trigger.click();
    expect(document.querySelector('.theme-select-menu')).not.toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(tab.contains(document.activeElement)).toBe(true);

    document.activeElement!.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    document.dispatchEvent(new PointerEvent('pointercancel', { bubbles: true }));
    await flushMicrotasks();

    expect(document.querySelector('.theme-select-menu')).not.toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(tab.contains(document.activeElement)).toBe(true);
  });

  it('宿主 innerHTML 重挂载 tab 时按 id 迁移 handle：菜单不关、trigger 复用且事件绑定到新 select', async () => {
    const tabHtml = (modeSelected: string) => `
      <select id="mode" class="b3-select">
        <option value="a" ${modeSelected === 'a' ? 'selected' : ''}>模式 A</option>
        <option value="b" ${modeSelected === 'b' ? 'selected' : ''}>模式 B</option>
      </select>
      <select id="other" class="b3-select">
        <option value="x" selected>X</option>
        <option value="y">Y</option>
      </select>`;
    document.body.innerHTML = `<div class="config__tab-container" id="tab">${tabHtml('a')}</div>`;
    const tab = document.querySelector<HTMLElement>('#tab')!;
    mountHost();

    const initialMode = tab.querySelector<HTMLSelectElement>('#mode')!;
    const triggerNode = initialMode.nextElementSibling as HTMLButtonElement;
    expect(triggerNode.matches('.theme-select-trigger')).toBe(true);
    triggerNode.click();
    const menu = document.querySelector<HTMLElement>('.theme-select-menu')!;
    const menuId = menu.id;
    expect(menuId).toBeTruthy();

    tab.innerHTML = tabHtml('a');
    await flushMicrotasks();

    const openMenu = document.querySelector<HTMLElement>('.theme-select-menu');
    expect(openMenu).toBe(menu);
    expect(menu.isConnected).toBe(true);
    expect(menu.id).toBe(menuId);
    expect(document.querySelectorAll('.theme-select-trigger')).toHaveLength(2);
    const newMode = tab.querySelector<HTMLSelectElement>('#mode')!;
    const newOther = tab.querySelector<HTMLSelectElement>('#other')!;
    expect(newMode).not.toBe(initialMode);
    expect(triggerNode.previousElementSibling).toBe(newMode);
    expect(newMode.nextElementSibling).toBe(triggerNode);
    expect(newMode.classList.contains('theme-select-native')).toBe(true);
    expect(document.activeElement).toBe(triggerNode);
    expect(tab.contains(document.activeElement)).toBe(true);
    expect(newOther.nextElementSibling?.matches('.theme-select-trigger')).toBe(true);
    expect(newOther.nextElementSibling).not.toBe(triggerNode);

    const changeSpy = vi.fn();
    newMode.addEventListener('change', changeSpy);
    document.querySelector<HTMLButtonElement>('.theme-select-menu [data-value="b"]')!.click();
    expect(newMode.value).toBe('b');
    expect(changeSpy).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.theme-select-menu')).toBeNull();
    expect(document.activeElement).toBe(triggerNode);
  });

  it('同 id 重挂选中值改变：同一菜单节点与 trigger 复用，文案/ARIA/活动项同步且事件只归属新 select', async () => {
    const tabHtml = (selected: string) => `
      <select id="mode" class="b3-select">
        <option value="a" ${selected === 'a' ? 'selected' : ''}>模式 A</option>
        <option value="b" ${selected === 'b' ? 'selected' : ''}>模式 B</option>
      </select>`;
    document.body.innerHTML = `<div class="config__tab-container" id="tab">${tabHtml('a')}</div>`;
    const tab = document.querySelector<HTMLElement>('#tab')!;
    mountHost();

    const oldSelect = tab.querySelector<HTMLSelectElement>('#mode')!;
    const triggerNode = oldSelect.nextElementSibling as HTMLButtonElement;
    triggerNode.click();
    const menu = document.querySelector<HTMLElement>('.theme-select-menu')!;
    expect(triggerNode.textContent).toBe('模式 A');

    tab.innerHTML = tabHtml('b');
    await flushMicrotasks();

    const newMode = tab.querySelector<HTMLSelectElement>('#mode')!;
    expect(newMode).not.toBe(oldSelect);
    expect(newMode.value).toBe('b');
    expect(newMode.nextElementSibling).toBe(triggerNode);
    expect(triggerNode.previousElementSibling).toBe(newMode);
    expect(triggerNode.textContent).toBe('模式 B');
    expect(document.querySelector('.theme-select-menu')).toBe(menu);
    expect(menu.isConnected).toBe(true);
    expect(triggerNode.getAttribute('aria-expanded')).toBe('true');
    const controls = triggerNode.getAttribute('aria-controls')!;
    expect(controls).toBe(menu.id);
    expect(document.getElementById(controls)).toBe(menu);

    const activeDesc = triggerNode.getAttribute('aria-activedescendant')!;
    const activeEl = document.getElementById(activeDesc);
    expect(activeEl && menu.contains(activeEl)).toBe(true);
    expect(activeEl?.dataset.value).toBe('b');
    expect(activeEl?.getAttribute('aria-selected')).toBe('true');
    expect(menu.querySelector('[data-value="a"]')?.getAttribute('aria-selected')).toBe('false');

    const newChange = vi.fn();
    const oldChange = vi.fn();
    newMode.addEventListener('change', newChange);
    oldSelect.addEventListener('change', oldChange);
    key(triggerNode, 'ArrowUp');
    key(triggerNode, 'Enter');
    expect(newMode.value).toBe('a');
    expect(triggerNode.textContent).toBe('模式 A');
    expect(newChange).toHaveBeenCalledTimes(1);
    expect(oldChange).not.toHaveBeenCalled();

    oldSelect.value = 'b';
    oldSelect.dispatchEvent(new Event('change', { bubbles: true }));
    await flushMicrotasks();
    expect(triggerNode.textContent).toBe('模式 A');
  });

  it('菜单开着时移除 select 且无替代节点：销毁 trigger 并关闭菜单', async () => {
    document.body.innerHTML =
      '<select id="solo" class="b3-select"><option value="a">A</option><option value="b">B</option></select>';
    const select = document.querySelector<HTMLSelectElement>('#solo')!;
    mountHost();

    const trigger = document.querySelector<HTMLButtonElement>('.theme-select-trigger')!;
    trigger.click();
    expect(document.querySelector('.theme-select-menu')).not.toBeNull();

    select.remove();
    await flushMicrotasks();

    expect(document.querySelector('.theme-select-trigger')).toBeNull();
    expect(document.querySelector('.theme-select-menu')).toBeNull();
  });

  it('错位修复保留插入节点位置并恢复焦点；外部主动聚焦其它控件不抢焦点且重绑时同样不抢', async () => {
    document.body.innerHTML =
      '<div id="tab"><select id="s" class="b3-select"><option value="a">A</option><option value="b">B</option></select></div>' +
      '<input id="other" type="text">';
    mountHost();
    const select = document.getElementById('s') as HTMLSelectElement;
    const trigger = select.nextElementSibling as HTMLButtonElement;
    trigger.click();
    const menu = document.querySelector<HTMLElement>('.theme-select-menu')!;
    expect(document.activeElement).toBe(trigger);

    const inserted = document.createElement('span');
    select.after(inserted);
    await flushMicrotasks();
    expect(select.nextElementSibling).toBe(trigger);
    expect(trigger.previousElementSibling).toBe(select);
    expect(trigger.nextElementSibling).toBe(inserted);
    expect(document.querySelector('.theme-select-menu')).toBe(menu);
    expect(document.activeElement).toBe(trigger);

    const other = document.getElementById('other') as HTMLInputElement;
    other.focus();
    select.after(document.createElement('i'));
    await flushMicrotasks();
    expect(document.activeElement).toBe(other);
    expect(document.querySelector('.theme-select-menu')).toBeNull();

    trigger.click();
    expect(document.querySelector('.theme-select-menu')).not.toBeNull();
    document.getElementById('tab')!.innerHTML =
      '<select id="s" class="b3-select"><option value="a">A</option><option value="b">B</option></select>';
    other.focus();
    await flushMicrotasks();
    expect(document.activeElement).toBe(other);
    expect(document.querySelector('.theme-select-menu')).toBeNull();
  });

  it('wrapMenuInput 已 attach 到可见字体菜单后，无关 childList 重扫不重复 attach 重置光标', async () => {
    document.body.innerHTML = `
      <div class="config-item" data-font-config-key="globalFontFamilies">
        <input id="font-idem" class="b3-select fn__flex-center" data-menu="true" readonly value="HarmonyOS Sans SC">
      </div>
      <div id="commonMenu" class="b3-menu fn__none" data-name="appearanceFontFamily-globalFontFamilies"></div>
      <div id="side"></div>`;
    const input = document.querySelector<HTMLInputElement>('#font-idem')!;
    const menu = document.querySelector<HTMLElement>('#commonMenu')!;
    const side = document.querySelector<HTMLElement>('#side')!;
    input.addEventListener('click', () => {
      input.setAttribute('aria-expanded', 'true');
      menu.classList.remove('fn__none');
      menu.innerHTML = `
        <div class="b3-menu__filter"><input data-type="font-search"></div>
        <div class="b3-list"><div class="b3-list-item">HarmonyOS Sans SC</div></div>`;
      menu.querySelector<HTMLInputElement>('[data-type="font-search"]')!.focus();
    });
    mountHost();
    await flushMicrotasks();

    input.click();
    await flushMicrotasks();
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(document.activeElement).toBe(input);

    input.setSelectionRange(1, 1);
    const focusSpy = vi.spyOn(input, 'focus');
    for (let round = 0; round < 3; round++) {
      const extra = document.createElement('select');
      extra.className = 'b3-select';
      extra.append(new Option('临时', 'tmp'));
      side.append(extra);
      await flushMicrotasks();
      extra.remove();
      await flushMicrotasks();
    }

    expect(document.querySelectorAll('.theme-select-host-field')).toHaveLength(1);
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);
    expect(input.selectionStart).toBe(1);
    expect(input.selectionEnd).toBe(1);
    expect(focusSpy).not.toHaveBeenCalled();
  });

  it('无关变更不重扫，外部新增 select 最多一轮根级候选扫描且实际增强成功并收敛', async () => {
    document.body.innerHTML = '<select id="self-a" class="b3-select"><option>A</option></select>';
    const root = document.documentElement;
    const querySpy = vi.spyOn(root, 'querySelectorAll');
    const candidateScans = () => querySpy.mock.calls.filter(([q]) => q === 'select.b3-select').length;
    mountHost();
    querySpy.mockClear();

    await flushMicrotasks();
    expect(querySpy).not.toHaveBeenCalled();

    const unrelated = document.createElement('div');
    document.body.append(unrelated);
    unrelated.remove();
    await flushMicrotasks();
    expect(candidateScans()).toBe(0);
    expect(querySpy).not.toHaveBeenCalled();

    const extra = document.createElement('select');
    extra.className = 'b3-select';
    extra.append(new Option('B', 'b'));
    document.body.append(extra);
    await flushMicrotasks();
    expect(candidateScans()).toBeLessThanOrEqual(1);
    expect(extra.nextElementSibling?.matches('.theme-select-trigger')).toBe(true);
    expect(extra.classList.contains('theme-select-native')).toBe(true);

    querySpy.mockClear();
    await flushMicrotasks();
    expect(querySpy).not.toHaveBeenCalled();
  });

  it('同一任务先改旧 select 属性再 innerHTML 同 id 重挂：局部回调不提前销毁打开中的菜单', async () => {
    const html = (value: string) => `
      <select id="race" class="b3-select">
        <option value="a" ${value === 'a' ? 'selected' : ''}>A</option>
        <option value="b" ${value === 'b' ? 'selected' : ''}>B</option>
      </select>`;
    document.body.innerHTML = `<div id="tab">${html('a')}</div>`;
    const tab = document.getElementById('tab')!;
    mountHost();

    const oldSelect = document.getElementById('race') as HTMLSelectElement;
    const trigger = oldSelect.nextElementSibling as HTMLButtonElement;
    const oldChange = vi.fn();
    oldSelect.addEventListener('change', oldChange);
    trigger.click();
    const menu = document.querySelector<HTMLElement>('.theme-select-menu')!;
    expect(menu.id).toBeTruthy();

    oldSelect.title = 'changed-before-replace';
    tab.innerHTML = html('b');
    await flushMicrotasks();

    const nextSelect = document.getElementById('race') as HTMLSelectElement;
    expect(nextSelect).not.toBe(oldSelect);
    expect(nextSelect.nextElementSibling).toBe(trigger);
    expect(document.querySelector<HTMLElement>('.theme-select-menu')).toBe(menu);
    expect(menu.isConnected).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(trigger.textContent).toBe('B');
    expect(oldSelect.classList.contains('theme-select-native')).toBe(false);

    const newChange = vi.fn();
    nextSelect.addEventListener('change', newChange);
    key(trigger, 'ArrowDown');
    key(trigger, 'Enter');
    expect(nextSelect.value).toBe('a');
    expect(newChange).toHaveBeenCalledTimes(1);
    expect(oldChange).not.toHaveBeenCalled();
  });

  it('字体菜单隐藏后复用同一 filter DOM：focusin 或根级重扫均可重连并返回 trigger 焦点', async () => {
    document.body.innerHTML = `
      <div class="config-item" data-font-config-key="editor.fontFamilies">
        <input id="editor.fontFamilies" class="b3-select fn__flex-center" data-menu="true" readonly value="HarmonyOS Sans SC">
      </div>
      <div id="commonMenu" class="b3-menu fn__none" data-name="appearanceFontFamily-editor.fontFamilies">
        <div class="b3-menu__filter"><input data-type="font-search"></div><div class="b3-list"></div>
      </div>`;
    const input = document.getElementById('editor.fontFamilies') as HTMLInputElement;
    const menu = document.getElementById('commonMenu')!;
    const filterNode = menu.querySelector<HTMLInputElement>('[data-type="font-search"]')!;
    mountHost();
    await flushMicrotasks();

    input.setAttribute('aria-expanded', 'true');
    menu.classList.remove('fn__none');
    filterNode.focus();
    expect(document.activeElement).toBe(input);
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);
    expect(input.value).toBe('HarmonyOS Sans SC, ');

    input.setAttribute('aria-expanded', 'false');
    menu.classList.add('fn__none');
    await flushMicrotasks();
    expect(menu.classList.contains('theme-select-host-menu')).toBe(false);
    expect(input.value).toBe('HarmonyOS Sans SC');

    // 第一次重开：filter 元素完全复用，通过 focusin 重连并把焦点还给 trigger
    input.setAttribute('aria-expanded', 'true');
    menu.classList.remove('fn__none');
    filterNode.focus();
    expect(document.activeElement).toBe(input);
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);
    expect(menu.querySelector('[data-type="font-search"]')).toBe(filterNode);

    // 第二次重开：不触发 focusin，由根级重扫发现可见菜单并自动重连
    input.setAttribute('aria-expanded', 'false');
    menu.classList.add('fn__none');
    await flushMicrotasks();
    expect(menu.classList.contains('theme-select-host-menu')).toBe(false);

    input.setAttribute('aria-expanded', 'true');
    menu.classList.remove('fn__none');
    // 根级 watcher 只响应相关选择器节点：用一个临时 select 触发一次真实根级重扫
    const triggerRescan = document.createElement('select');
    triggerRescan.className = 'b3-select';
    triggerRescan.append(new Option('临时', 'tmp'));
    document.body.append(triggerRescan);
    await flushMicrotasks();
    triggerRescan.remove();
    await flushMicrotasks();
    expect(menu.classList.contains('theme-select-host-menu')).toBe(true);
    expect(document.activeElement).toBe(input);
    expect(menu.querySelector('[data-type="font-search"]')).toBe(filterNode);
  });

  it('快速重开叠加退场克隆：aria-controls 与 aria-activedescendant 在整份文档唯一且指向当前菜单', async () => {
    disposables.add(mountMenuPopups());
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 20, 240, 200));
    document.body.innerHTML =
      '<select id="fast" class="b3-select"><option value="a" selected>A</option><option value="b">B</option></select>';
    mountHost();
    const trigger = document.querySelector<HTMLButtonElement>('.theme-select-trigger')!;

    for (let cycle = 0; cycle < 3; cycle++) {
      trigger.click();
      const opened = document.querySelector<HTMLElement>('.theme-select-menu:not([data-theme-menu-clone])')!;
      trigger.click();
      expect(opened.isConnected).toBe(false);

      const clone = document.querySelector<HTMLElement>('[data-theme-menu-clone]')!;
      expect(clone).toBeTruthy();
      expect(clone.isConnected).toBe(true);

      trigger.click();
      const current = document.querySelector<HTMLElement>('.theme-select-menu:not([data-theme-menu-clone])')!;
      expect(current).toBeTruthy();
      expect(current.isConnected).toBe(true);
      expect(clone.isConnected).toBe(true);

      const controls = trigger.getAttribute('aria-controls')!;
      expect(controls).toBeTruthy();
      expect(controls).toBe(current.id);
      const controlsMatches = document.querySelectorAll(`[id="${CSS.escape(controls)}"]`);
      expect(controlsMatches).toHaveLength(1);
      expect(controlsMatches[0]).toBe(current);
      expect(document.getElementById(controls)).toBe(current);

      const desc = trigger.getAttribute('aria-activedescendant')!;
      expect(desc).toBeTruthy();
      const descMatches = document.querySelectorAll(`[id="${CSS.escape(desc)}"]`);
      expect(descMatches).toHaveLength(1);
      expect(document.getElementById(desc)).toBe(descMatches[0]);
      expect(current.contains(descMatches[0]!)).toBe(true);
      expect(descMatches[0]!.getAttribute('role')).toBe('option');

      if (cycle < 2) trigger.click();
    }

    disposables.clear();
    expect(document.querySelectorAll('.theme-select-menu, [data-theme-menu-clone]')).toHaveLength(0);
  });

  it('36 个同 id select 批量重建复用原 trigger、observe 线性有界，重绑后新节点变化实时同步且旧节点失效', async () => {
    const buildHtml = () =>
      Array.from(
        { length: 36 },
        (_, i) =>
          `<select id="batch-${i}" class="b3-select"><option value="a">A</option><option value="b">B</option></select>`
      ).join('');
    document.body.innerHTML = `<div id="batch">${buildHtml()}</div>`;
    const batch = document.getElementById('batch')!;
    mountHost();

    const oldSelects = Array.from({ length: 36 }, (_, i) => document.getElementById(`batch-${i}`) as HTMLSelectElement);
    const oldTriggers = Array.from(
      { length: 36 },
      (_, i) => document.getElementById(`batch-${i}`)!.nextElementSibling as HTMLButtonElement
    );
    expect(new Set(oldTriggers).size).toBe(36);

    const observeSpy = vi.spyOn(MutationObserver.prototype, 'observe');
    batch.innerHTML = buildHtml();
    await flushMicrotasks();

    expect(observeSpy.mock.calls.length).toBeLessThanOrEqual(36);
    const newSelects = Array.from({ length: 36 }, (_, i) => document.getElementById(`batch-${i}`) as HTMLSelectElement);
    for (let i = 0; i < 36; i++) {
      expect(newSelects[i]!.nextElementSibling).toBe(oldTriggers[i]);
      expect(newSelects[i]!.classList.contains('theme-select-native')).toBe(true);
    }

    for (const select of newSelects) select.disabled = true;
    await flushMicrotasks();
    for (const trigger of oldTriggers) expect(trigger.disabled).toBe(true);

    for (let i = 0; i < 36; i += 2) newSelects[i]!.disabled = false;
    newSelects[0]!.querySelector('option')!.textContent = '新节点标签';
    await flushMicrotasks();
    for (let i = 0; i < 36; i++) {
      expect(oldTriggers[i]!.disabled).toBe(i % 2 === 1);
    }
    expect(oldTriggers[0]!.textContent).toContain('新节点标签');

    for (const select of oldSelects) {
      select.disabled = false;
      select.options[0]!.textContent = '旧节点残留标签';
      select.value = 'b';
    }
    oldSelects[0]!.dispatchEvent(new Event('change', { bubbles: true }));
    await flushMicrotasks();
    for (let i = 0; i < 36; i++) {
      expect(oldTriggers[i]!.disabled).toBe(i % 2 === 1);
      expect(newSelects[i]!.disabled).toBe(i % 2 === 1);
    }
    expect(oldTriggers[0]!.textContent).toBe('新节点标签');

    observeSpy.mockClear();
    disposables.clear();
    expect(document.querySelectorAll('.theme-select-trigger')).toHaveLength(0);
    expect(batch.querySelectorAll('.theme-select-native')).toHaveLength(0);
    expect(observeSpy).not.toHaveBeenCalled();
  });

  it('重复歧义 id 场景旧 handle 不绑定任一候选，原 trigger 断开且两个新 trigger 各自相邻', async () => {
    document.body.innerHTML =
      '<div id="amb"><select id="dup" class="b3-select"><option value="a">A</option></select></div>';
    const amb = document.getElementById('amb')!;
    mountHost();
    const originalTrigger = amb.querySelector<HTMLElement>('.theme-select-trigger')!;
    expect(originalTrigger).toBeTruthy();
    expect(originalTrigger.isConnected).toBe(true);

    amb.innerHTML =
      '<select id="dup" class="b3-select" data-k="1"><option value="a">A</option></select>' +
      '<select id="dup" class="b3-select" data-k="2"><option value="a">A</option></select>';
    await flushMicrotasks();

    const triggers = amb.querySelectorAll<HTMLElement>('.theme-select-trigger');
    expect(triggers).toHaveLength(2);
    expect(triggers[0]).not.toBe(originalTrigger);
    expect(triggers[1]).not.toBe(originalTrigger);
    expect(originalTrigger.isConnected).toBe(false);

    const first = amb.querySelector<HTMLSelectElement>('[data-k="1"]')!;
    const second = amb.querySelector<HTMLSelectElement>('[data-k="2"]')!;
    expect(first.nextElementSibling).toBe(triggers[0]);
    expect(second.nextElementSibling).toBe(triggers[1]);
    expect(first.classList.contains('theme-select-native')).toBe(true);
    expect(second.classList.contains('theme-select-native')).toBe(true);
  });
});
