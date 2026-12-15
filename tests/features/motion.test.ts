import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { compile } from 'sass';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DisposableStore } from '@/lifecycle';
import { menuDuration, parseDuration } from '@/features/motion';
import { menuAnimFeature } from '@/features/menu-anim';
import { popupAnimFeature } from '@/features/popup-anim';
import { submenuAnimFeature } from '@/features/submenu-anim';
import { avTabIndicatorFeature } from '@/features/tab-bar/av-tab-indicator';

const disposables = new DisposableStore();
const context = { root: document.documentElement, options: {}, disposables };

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  disposables.clear();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

it.each([
  ['0', 0],
  ['0ms', 0],
  ['0s', 0],
  ['.4s', 400],
  [' 230.5ms ', 230.5],
  ['-1ms', 99],
  ['12px', 99],
  ['123', 99],
  ['', 99],
])('CSS 时间 %s 按标准单位转换并保留零时长', (value, expected) => {
  expect(parseDuration(value, 99)).toBe(expected);
});

function mountMenu() {
  const element = document.createElement('div');
  element.className = 'b3-menu';
  element.append(document.createElement('button'));
  document.body.append(element);
  vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 10, 80, 80));
  const menu = {
    element,
    popup: () => element.classList.remove('fn__none'),
    remove: () => element.classList.add('fn__none'),
  };
  vi.stubGlobal('siyuan', { menus: { menu } });
  menuAnimFeature.mount(context);
  return menu;
}

function animationEnd(el: Element, name = 'ts-menu-exit-fade') {
  el.dispatchEvent(Object.assign(new Event('animationend', { bubbles: true }), { animationName: name }));
}

it.each([true, false])('减少动态或零时长时不克隆退场菜单，reduce=%s', (reduce) => {
  vi.stubGlobal('matchMedia', () => ({ matches: reduce }));
  const menu = mountMenu();
  if (!reduce) menu.element.style.cssText = '--ts-menu-enter-duration:0ms;--ts-menu-exit-duration:0s';
  menu.popup();
  expect(menu.element.classList.contains('theme-menu--entering')).toBe(false);
  menu.remove();
  expect(document.querySelector('[data-theme-menu-clone]')).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it('菜单只等自身的淡出，并在重开或卸载时同步清理旧动画', () => {
  const menu = mountMenu();
  menu.popup();
  menu.remove();
  const clone = document.querySelector('[data-theme-menu-clone]')!;
  animationEnd(clone.firstElementChild!);
  animationEnd(clone, 'ts-menu-exit-scale');
  expect(clone.isConnected).toBe(true);
  animationEnd(clone);
  expect(clone.isConnected).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
  menu.popup();
  menu.remove();
  menu.popup();
  expect(document.querySelector('[data-theme-menu-clone]')).toBeNull();
  disposables.clear();
  expect(menu.element.classList.contains('theme-menu--entering')).toBe(false);
  expect(menu.element.style.transformOrigin).toBe('');
  expect(vi.getTimerCount()).toBe(0);
});

it('子菜单重开后旧的退场计时器不会清掉下一次退场', async () => {
  document.body.innerHTML =
    '<div class="b3-menu"><div class="b3-menu__item b3-menu__item--show"><div class="b3-menu__submenu"></div></div></div>';
  const item = document.querySelector<HTMLElement>('.b3-menu__item')!;
  const submenu = item.firstElementChild!;
  submenuAnimFeature.mount(context);
  item.classList.remove('b3-menu__item--show');
  await Promise.resolve();
  vi.advanceTimersByTime(180);
  item.classList.add('b3-menu__item--show');
  await Promise.resolve();
  item.classList.remove('b3-menu__item--show');
  await Promise.resolve();
  vi.advanceTimersByTime(100);
  expect(submenu.classList.contains('theme-submenu--closing')).toBe(true);
  animationEnd(submenu);
  expect(submenu.classList.contains('theme-submenu--closing')).toBe(false);
});

it('浮层重开后不会被旧的 animationend 置回隐藏状态，时间覆盖原样保留', async () => {
  popupAnimFeature.mount(context);
  const hint = document.createElement('div');
  hint.className = 'protyle-hint';
  hint.style.cssText = '--ts-menu-enter-duration: 99ms; --ts-popup-exit-duration: 66ms;';
  document.body.append(hint);
  await Promise.resolve();
  expect(menuDuration(hint, 'enter', true)).toBe(99);
  expect(hint.classList.contains('theme-popup--entering')).toBe(true);
  hint.classList.add('fn__none');
  await Promise.resolve();
  expect(hint.classList.contains('theme-popup--closing')).toBe(true);
  hint.classList.remove('fn__none');
  await Promise.resolve();
  animationEnd(hint);
  hint.classList.add('fn__none');
  await Promise.resolve();
  expect(hint.classList.contains('theme-popup--closing')).toBe(true);
  disposables.clear();
  expect(hint.classList.contains('theme-popup--closing')).toBe(false);
  expect(hint.style.getPropertyValue('--ts-popup-exit-duration')).toBe('66ms');
  expect(vi.getTimerCount()).toBe(0);
});

it('只在当前数据库面板实例拦截 remove，卸载时完整恢复', async () => {
  const remove = Element.prototype.remove;
  popupAnimFeature.mount(context);
  document.body.innerHTML = '<div class="av__panel"><div class="b3-menu"></div></div>';
  await Promise.resolve();
  const panel = document.querySelector<HTMLElement>('.av__panel')!;
  expect(Element.prototype.remove).toBe(remove);
  expect(panel.remove).not.toBe(remove);
  disposables.clear();
  expect(panel.remove).toBe(remove);
  expect(vi.getTimerCount()).toBe(0);
});

const views =
  '<div class="av__header"><div class="av__views"><div class="layout-tab-bar"><div class="item item--focus"></div><div class="item"></div></div></div></div>';

function mountViews() {
  const animations: { cancel: ReturnType<typeof vi.fn>; onfinish?: () => void }[] = [];
  const animate = vi.fn(() => {
    const anim = { cancel: vi.fn() };
    animations.push(anim);
    return anim;
  });
  const descriptor = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
  Object.defineProperty(Element.prototype, 'animate', { value: animate, configurable: true });
  disposables.add({
    dispose() {
      if (descriptor) Object.defineProperty(Element.prototype, 'animate', descriptor);
      else Reflect.deleteProperty(Element.prototype, 'animate');
    },
  });
  document.body.innerHTML = `<div class="av">${views}</div><div class="av">${views}</div>`;
  const [first, second] = document.querySelectorAll<HTMLElement>('.av');
  avTabIndicatorFeature.mount(context);
  return { first, second, animate, animations };
}

it('多数据库仅接管点击所在块的页签栏，沿用主题时序和尺寸', async () => {
  const { first, second, animate, animations } = mountViews();
  const bar = second.querySelector<HTMLElement>('.layout-tab-bar')!;
  bar.style.cssText =
    '--ts-tab-indicator-duration:.2s;--ts-tab-indicator-easing:linear;--ts-tab-indicator-height:5px;--ts-tab-indicator-inset:8px;--ts-tab-indicator-min-width:36px';
  vi.spyOn(bar.firstElementChild!, 'getBoundingClientRect').mockReturnValue(new DOMRect(20, 0, 96, 42));
  vi.spyOn(bar.lastElementChild!, 'getBoundingClientRect').mockReturnValue(new DOMRect(116, 0, 44, 42));
  bar.lastElementChild!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  expect(animate).toHaveBeenCalledWith(
    [
      { left: '28px', width: '80px' },
      { left: '124px', width: '36px' },
    ],
    { duration: 200, easing: 'linear', fill: 'both' }
  );
  expect(document.querySelector<HTMLElement>('.theme-av-indicator')?.style.height).toBe('5px');
  first.innerHTML = views;
  second.innerHTML = views;
  await Promise.resolve();
  expect(first.querySelector('[data-ts-av-indicator]')).toBeNull();
  expect(second.querySelector('[data-ts-av-indicator]')).not.toBeNull();
  animations[0].onfinish!();
  expect(document.querySelector('[data-ts-av-indicator],.theme-av-indicator')).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it('连续切换时上一次的回调不会清掉本次浮层，卸载时恢复 CSS 指示条', () => {
  const { first, second, animations } = mountViews();
  first.querySelector<HTMLElement>('.item:last-child')!.click();
  const stale = animations[0].onfinish!;
  second.querySelector<HTMLElement>('.item:last-child')!.click();
  stale();
  expect(animations[0].cancel).toHaveBeenCalledOnce();
  expect(document.querySelectorAll('.theme-av-indicator')).toHaveLength(1);
  expect(first.querySelector('[data-ts-av-indicator]')).toBeNull();
  expect(second.querySelector('[data-ts-av-indicator]')).not.toBeNull();
  disposables.clear();
  expect(document.querySelector('[data-ts-av-indicator],.theme-av-indicator')).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

const tabStyle = resolve(process.cwd(), '../rem-craft-dev/src/components/tab-bar.scss');
it.skipIf(!existsSync(tabStyle))('指示条 WAAPI 默认时长与曲线匹配配套主题的实际 CSS', () => {
  const { css } = compile(tabStyle);
  const value = (name: string) => css.match(new RegExp('--ts-tab-indicator-' + name + ':\\s*([^;]+);'))![1].trim();
  const { first, animate } = mountViews();
  first.querySelector<HTMLElement>('.item:last-child')!.click();
  expect(animate).toHaveBeenCalledWith(
    expect.any(Array),
    expect.objectContaining({
      duration: parseDuration(value('duration'), -1),
      easing: value('easing'),
    })
  );
});
