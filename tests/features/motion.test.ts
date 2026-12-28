import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { compile } from 'sass';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DisposableStore } from '@/lifecycle';
import { rippleFeature } from '@/features/ripple';
import { menuDuration, motionDefaults, parseDuration, spatialTrack, springs } from '@/features/motion';
import { menuAnimFeature } from '@/features/menu-anim';
import { popupAnimFeature } from '@/features/popup-anim';
import { submenuAnimFeature } from '@/features/submenu-anim';
import { avTabIndicatorFeature } from '@/features/tab-bar/av-tab-indicator';
import { flushMicrotasks } from '../helpers/dom';
import { trackNativeObservers } from '../helpers/observers';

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

it('通用浮层连续 100 轮创建移除后活跃观察器与计时器回基线，退场克隆未退场时不被观察，撤销协议先清再复位', async () => {
  const tracker = trackNativeObservers();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 40, 320, 280));

  menuAnimFeature.mount(context);
  await flushMicrotasks();
  const baseline = tracker.active.size;
  expect(baseline).toBeGreaterThan(0);

  for (let i = 0; i < 100; i++) {
    const popup = document.createElement('div');
    popup.id = `source-popup-${i}`;
    popup.setAttribute('data-ts-popup', 'menu');
    popup.innerHTML = '<button>day</button>';
    document.body.append(popup);
    await flushMicrotasks();
    expect(popup.classList.contains('theme-menu--entering')).toBe(true);

    if (i % 10 === 0) {
      popup.dispatchEvent(
        new CustomEvent('ts-popup-close', {
          bubbles: true,
          cancelable: true,
          detail: {
            close: () => {
              popup.remove();
            },
          },
        })
      );
      const clone = document.querySelector<HTMLElement>('[data-theme-menu-clone]')!;
      expect(clone).toBeTruthy();
      expect(popup.isConnected).toBe(false);

      // 保持退场克隆连接直到 MutationObserver 与相关微任务全部投递完
      await flushMicrotasks();
      expect(clone.isConnected).toBe(true);
      expect(clone.hasAttribute('id')).toBe(false);
      expect(clone.classList.contains('theme-menu--entering')).toBe(false);
      expect(tracker.active.size).toBe(baseline);
      for (const observer of tracker.active) {
        for (const target of tracker.targets.get(observer) ?? []) {
          expect(target === clone || clone.contains(target)).toBe(false);
        }
      }

      // 之后才结束退场并验证克隆移除、计时器归零
      animationEnd(clone);
      expect(clone.isConnected).toBe(false);
      await flushMicrotasks();
      expect(tracker.active.size).toBe(baseline);
      expect(vi.getTimerCount()).toBe(0);
    } else {
      popup.remove();
      await flushMicrotasks();
      expect(tracker.active.size).toBe(baseline);
      expect(vi.getTimerCount()).toBe(0);
    }
  }

  // 协议属性被撤销：保留节点但退出接管（清入场类与内联起点）；重新声明协议再接管
  const kept = document.createElement('div');
  kept.setAttribute('data-ts-popup', 'menu');
  document.body.append(kept);
  await flushMicrotasks();
  expect(kept.classList.contains('theme-menu--entering')).toBe(true);
  kept.removeAttribute('data-ts-popup');
  await flushMicrotasks();
  expect(kept.classList.contains('theme-menu--entering')).toBe(false);
  expect(kept.style.transformOrigin).toBe('');
  expect(tracker.active.size).toBe(baseline);
  expect(vi.getTimerCount()).toBe(0);

  kept.setAttribute('data-ts-popup', 'menu');
  await flushMicrotasks();
  expect(kept.classList.contains('theme-menu--entering')).toBe(true);

  kept.remove();
  await flushMicrotasks();
  disposables.clear();
  expect(tracker.active.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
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

it('空间弹簧重定向时接续当前位置和速度，自定义曲线保持原样', () => {
  const timing = springs['default-spatial'];
  const original = spatialTrack(timing, 0, 100);
  const at = (time: number) => ({ currentTime: time }) as Animation;
  const current = original.sample(at(60))!;
  expect(current.position).toBeGreaterThan(0);
  expect(current.velocity).toBeGreaterThan(0);
  const next = spatialTrack(timing, current.position, 200, current.velocity);
  expect(next.sample(at(0))!.position).toBe(current.position);
  expect(next.sample(at(1))!.velocity).toBeGreaterThan(current.velocity * 0.9);
  const reverse = spatialTrack(timing, current.position, 0, current.velocity);
  expect(reverse.sample(at(1))!.velocity).toBeGreaterThan(0);
  expect(reverse.sample(at(125))!.velocity).toBeLessThan(0);
  expect(reverse.sample(at(450))).toBeUndefined();
  const custom = spatialTrack({ duration: 450, easing: 'ease' }, 20, 70, 40);
  expect(custom.easing).toBe('ease');
  expect(custom.sample(at(60))).toBeUndefined();
  expect(spatialTrack(timing, 1, 1, 30).easing).toBe(timing.easing);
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

it.each([true, false])('菜单反向只继承 FastSpatial 的速度，内置曲线 %s', (builtin) => {
  const menu = mountMenu();
  const preset = springs['fast-spatial'];
  class Effect {
    getTiming() {
      return { duration: preset.duration };
    }
    getKeyframes() {
      const values = preset.easing
        .slice(7, -1)
        .split(',')
        .map((v, i) => v.trim() + ' ' + (100 * i) / 64 + '%');
      const easing = builtin ? 'linear(' + values.join(', ') + ')' : 'ease-in';
      return [{ scale: '0.8', easing }, { scale: '1' }];
    }
  }
  vi.stubGlobal('KeyframeEffect', Effect);
  menu.popup();
  menu.element.style.scale = '0.9';
  Object.defineProperty(menu.element, 'getAnimations', {
    value: () => [{ animationName: 'ts-menu-scale', currentTime: 48, effect: new Effect() }],
  });
  menu.remove();
  const clone = document.querySelector<HTMLElement>('[data-theme-menu-clone]')!;
  const curve = clone.style.getPropertyValue('--ts-from-scale-easing');
  if (builtin) {
    const values = curve.slice(7, -1).split(',').map(Number);
    expect(values).toHaveLength(65);
    expect(values[1]).toBeLessThan(0);
    expect(values.at(-1)).toBe(1);
  } else expect(curve).toBe('');
  expect(menu.element.style.getPropertyValue('--ts-from-scale-easing')).toBe('');
});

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

it('其他插件仍调用旧菜单包装方法时，关闭动效后不再创建克隆', () => {
  const menu = mountMenu();
  const previous = menu.remove;
  const later = vi.fn(() => previous.call(menu));
  menu.remove = later;
  disposables.clear();
  menu.remove();
  expect(later).toHaveBeenCalledOnce();
  expect(menu.element.classList.contains('fn__none')).toBe(true);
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

it('通用浮层协议接管入场，关闭事件先克隆退场再执行真实关闭', async () => {
  menuAnimFeature.mount(context);
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 100 }));
  const popup = document.createElement('div');
  popup.setAttribute('data-ts-popup', 'menu');
  popup.style.cssText = '--popup-width: 320px; visibility: hidden';
  popup.innerHTML = '<button>day</button>';
  vi.spyOn(popup, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 40, 320, 280));
  document.body.append(popup);
  await Promise.resolve();
  expect(popup.classList.contains('theme-menu--entering')).toBe(false);

  popup.style.visibility = 'visible';
  await Promise.resolve();
  expect(popup.classList.contains('theme-menu--entering')).toBe(true);
  expect(popup.style.transformOrigin).toBe('90px 60px');

  const close = vi.fn(() => {
    popup.replaceChildren();
    popup.remove();
  });
  const event = new CustomEvent('ts-popup-close', { bubbles: true, cancelable: true, detail: { close } });
  expect(popup.dispatchEvent(event)).toBe(false);
  expect(close).toHaveBeenCalledTimes(1);
  expect(popup.isConnected).toBe(false);
  const clone = document.querySelector<HTMLElement>('[data-theme-menu-clone]')!;
  expect(clone).toBeTruthy();
  expect(clone.style.getPropertyValue('--popup-width')).toBe('320px');
  expect(clone.style.transformOrigin).toBe('90px 60px');
  expect(clone.classList.contains('theme-menu--closing')).toBe(true);
  animationEnd(clone);
  expect(clone.isConnected).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it('通用浮层关闭后源节点延迟卸载不会重新触发入场', async () => {
  menuAnimFeature.mount(context);
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 100 }));
  const popup = document.createElement('div');
  popup.setAttribute('data-ts-popup', 'menu');
  popup.innerHTML = '<button>day</button>';
  vi.spyOn(popup, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 40, 320, 280));
  document.body.append(popup);
  await Promise.resolve();
  expect(popup.classList.contains('theme-menu--entering')).toBe(true);

  const close = vi.fn(() => {
    popup.style.visibility = 'hidden';
  });
  const event = new CustomEvent('ts-popup-close', { bubbles: true, cancelable: true, detail: { close } });
  expect(popup.dispatchEvent(event)).toBe(false);
  expect(close).toHaveBeenCalledTimes(1);
  expect(document.querySelector('[data-theme-menu-clone]')).toBeTruthy();

  popup.setAttribute('data-closed', '');
  popup.style.opacity = '0.5';
  await Promise.resolve();
  expect(popup.classList.contains('theme-menu--entering')).toBe(false);
  popup.remove();
  await Promise.resolve();
  const clone = document.querySelector<HTMLElement>('[data-theme-menu-clone]')!;
  animationEnd(clone);
  expect(clone.isConnected).toBe(false);
  expect(vi.getTimerCount()).toBe(0);
});

it('通用浮层原位隐藏后复用重开能重新播放进场', async () => {
  menuAnimFeature.mount(context);
  document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 100, clientY: 100 }));
  const popup = document.createElement('div');
  popup.setAttribute('data-ts-popup', 'menu');
  vi.spyOn(popup, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 40, 320, 280));
  document.body.append(popup);
  await Promise.resolve();
  expect(popup.classList.contains('theme-menu--entering')).toBe(true);

  popup.dispatchEvent(
    new CustomEvent('ts-popup-close', {
      bubbles: true,
      cancelable: true,
      detail: {
        close: () => {
          popup.style.visibility = 'hidden';
        },
      },
    })
  );
  await Promise.resolve();
  expect(popup.classList.contains('theme-menu--entering')).toBe(false);

  // 已隐藏的干净节点后续再发生无关样式变更时不能反复 reset 写内联样式（真实浏览器会因此死循环）。
  popup.style.visibility = 'hidden';
  await Promise.resolve();
  const removePropertySpy = vi.spyOn(CSSStyleDeclaration.prototype, 'removeProperty');
  popup.style.opacity = '0.5';
  await Promise.resolve();
  await Promise.resolve();
  expect(removePropertySpy).not.toHaveBeenCalled();
  removePropertySpy.mockRestore();

  popup.style.visibility = 'visible';
  await Promise.resolve();
  expect(popup.classList.contains('theme-menu--entering')).toBe(true);
  disposables.clear();
  expect(popup.classList.contains('theme-menu--entering')).toBe(false);
});

it('通用浮层退场克隆沿用祖先层叠上下文的 z-index', async () => {
  menuAnimFeature.mount(context);
  const layer = document.createElement('div');
  layer.style.cssText = 'position: fixed; isolation: isolate; z-index: 100000';
  const popup = document.createElement('div');
  popup.setAttribute('data-ts-popup', 'menu');
  popup.style.cssText = 'z-index: 50';
  popup.innerHTML = '<button>day</button>';
  vi.spyOn(popup, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 40, 320, 280));
  layer.append(popup);
  document.body.append(layer);
  await Promise.resolve();

  const close = vi.fn(() => popup.remove());
  popup.dispatchEvent(new CustomEvent('ts-popup-close', { bubbles: true, cancelable: true, detail: { close } }));
  const clone = document.querySelector<HTMLElement>('[data-theme-menu-clone]')!;
  expect(clone.style.zIndex).toBe('100000');
  animationEnd(clone);
  layer.remove();
  expect(vi.getTimerCount()).toBe(0);
});

it('通用浮层没有监听器或时长为零时不拦截关闭事件', async () => {
  const popup = document.createElement('div');
  popup.setAttribute('data-ts-popup', 'menu');
  popup.innerHTML = '<button>day</button>';
  vi.spyOn(popup, 'getBoundingClientRect').mockReturnValue(new DOMRect(10, 40, 320, 280));
  document.body.append(popup);
  const close = vi.fn();
  const dispatch = () =>
    popup.dispatchEvent(new CustomEvent('ts-popup-close', { bubbles: true, cancelable: true, detail: { close } }));
  expect(dispatch()).toBe(true);
  expect(close).not.toHaveBeenCalled();

  popup.style.cssText = '--ts-menu-enter-duration: 0ms; --ts-menu-exit-duration: 0s';
  menuAnimFeature.mount(context);
  await Promise.resolve();
  expect(dispatch()).toBe(true);
  expect(document.querySelector('[data-theme-menu-clone]')).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it('子菜单按 Compose End 锚点贴父菜单外缘并顶对齐父项', () => {
  document.body.innerHTML =
    '<div class="b3-menu"><div class="b3-menu__items"><div class="b3-menu__item"><div class="b3-menu__submenu"><div class="b3-menu__items"><div class="b3-menu__item"></div></div></div></div></div></div>';
  const menuElement = document.querySelector<HTMLElement>('.b3-menu')!;
  const item = menuElement.querySelector<HTMLElement>('.b3-menu__item')!;
  const submenu = item.firstElementChild as HTMLElement;
  vi.spyOn(menuElement, 'getBoundingClientRect').mockReturnValue(new DOMRect(44, 42, 199.21, 567));
  vi.spyOn(item, 'getBoundingClientRect').mockReturnValue(new DOMRect(48, 80, 191.21, 36));
  Object.defineProperties(submenu, {
    offsetWidth: { value: 192, configurable: true },
    offsetHeight: { value: 480, configurable: true },
  });
  const showSubMenu = vi.fn((element: HTMLElement) => {
    element.style.left = `${item.getBoundingClientRect().right + 8}px`;
    element.style.top = `${item.getBoundingClientRect().top - 9}px`;
  });
  const hostMenu = { showSubMenu };
  Object.defineProperty(window, 'siyuan', {
    value: { menus: { menu: hostMenu } },
    configurable: true,
    writable: true,
  });

  submenuAnimFeature.mount(context);
  hostMenu.showSubMenu(submenu);

  expect(showSubMenu).toHaveBeenCalledTimes(1);
  expect(submenu.style.left).toBe('243.21px');
  expect(submenu.style.top).toBe('80px');
  expect(submenu.style.getPropertyValue('--ts-submenu-origin')).toBe('0px 0px');
  Reflect.deleteProperty(window, 'siyuan');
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

it('其他插件恢复旧 destroy 后重新启用弹窗动效仍能接管退场', () => {
  class Dialog {
    element = document.createElement('div');
    destroying = false;
    destroy() {
      this.destroying = true;
    }
  }
  const host = { dialogs: [] as Dialog[] };
  vi.stubGlobal('siyuan', host);
  popupAnimFeature.mount(context);
  host.dialogs.push(new Dialog());
  const old = Dialog.prototype.destroy;
  Dialog.prototype.destroy = vi.fn();
  disposables.clear();
  Dialog.prototype.destroy = old;
  popupAnimFeature.mount(context);
  const dialog = new Dialog();
  dialog.element.className = 'date-picker-dialog';
  dialog.element.innerHTML = '<div class="b3-dialog"><div class="b3-dialog__container"></div></div>';
  document.body.append(dialog.element);
  host.dialogs.push(dialog);
  dialog.destroy();
  expect(dialog.destroying).toBe(true);
  expect(document.querySelectorAll('[data-theme-popup-clone]')).toHaveLength(1);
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
  menuAnimFeature.mount(context);
  popupAnimFeature.mount(context);
  document.body.innerHTML = '<div class="av__panel"><div class="b3-menu"></div></div>';
  await Promise.resolve();
  const panel = document.querySelector<HTMLElement>('.av__panel')!;
  expect(Element.prototype.remove).toBe(remove);
  expect(panel.remove).not.toBe(remove);
  const menu = panel.querySelector<HTMLElement>('.b3-menu')!;
  menu.className = 'b3-menu theme-popup--entering';
  expect(getComputedStyle(menu).animation).toContain('ts-menu-scale');
  menu.className = 'b3-menu theme-popup--closing';
  expect(getComputedStyle(menu).animation).toContain('ts-menu-exit-scale');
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

it('同库快速切换从旧指示条的实时位置和宽度起步，旧回调不会清掉新动画', async () => {
  const { first, animate, animations } = mountViews();
  first.querySelector<HTMLElement>('.item:last-child')!.click();
  const stale = animations[0].onfinish!;
  const indicator = document.querySelector<HTMLElement>('.theme-av-indicator')!;
  vi.spyOn(indicator, 'getBoundingClientRect').mockReturnValue(new DOMRect(39.25, 0, 52.5, 3));
  first.innerHTML = views;
  await Promise.resolve();
  first.querySelector<HTMLElement>('.item:last-child')!.click();
  stale();
  expect(animate).toHaveBeenLastCalledWith(
    [{ left: '39.25px', width: '52.5px' }, expect.anything()],
    expect.objectContaining(springs['default-spatial'])
  );
  expect(animations[0].cancel).toHaveBeenCalledOnce();
  expect(document.querySelectorAll('.theme-av-indicator')).toHaveLength(1);
  expect(first.querySelector('[data-ts-av-indicator]')).not.toBeNull();
});

it('不同数据库的页签动画独立运行，卸载时恢复所有 CSS 指示条', () => {
  const { first, second, animations } = mountViews();
  first.querySelector<HTMLElement>('.item:last-child')!.click();
  second.querySelector<HTMLElement>('.item:last-child')!.click();
  expect(animations[0].cancel).not.toHaveBeenCalled();
  expect(document.querySelectorAll('.theme-av-indicator')).toHaveLength(2);
  expect(document.querySelectorAll('[data-ts-av-indicator]')).toHaveLength(2);
  animations[0].onfinish!();
  expect(first.querySelector('[data-ts-av-indicator]')).toBeNull();
  expect(second.querySelector('[data-ts-av-indicator]')).not.toBeNull();
  disposables.clear();
  expect(document.querySelector('[data-ts-av-indicator],.theme-av-indicator')).toBeNull();
  expect(vi.getTimerCount()).toBe(0);
});

it('快速关闭和同位置重开分别接续屏幕上的缩放和透明度', () => {
  const menu = mountMenu();
  menu.popup();
  // jsdom 不播放 CSS 动画，模拟渲染器在移除类之前返回的中间帧。
  const computed = window.getComputedStyle;
  vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
    const style = computed(el);
    if (el.classList.contains('theme-menu--entering')) {
      style.scale = '0.827';
      style.opacity = '0.367';
    } else if (el.classList.contains('theme-menu--closing')) {
      style.scale = '0.812';
      style.opacity = '0.125';
    }
    return style;
  });
  menu.remove();
  const clone = document.querySelector<HTMLElement>('[data-theme-menu-clone]')!;
  expect(clone.style.getPropertyValue('--ts-from-scale')).toBe('0.827');
  expect(clone.style.getPropertyValue('--ts-from-opacity')).toBe('0.367');
  expect(clone.style.width).toBe('80px');
  menu.popup();
  expect(clone.isConnected).toBe(false);
  expect(menu.element.style.getPropertyValue('--ts-from-scale')).toBe('0.812');
  expect(menu.element.style.getPropertyValue('--ts-from-opacity')).toBe('0.125');
  vi.runAllTimers();
  expect(menu.element.style.getPropertyValue('--ts-from-scale')).toBe('');
  expect(menu.element.style.getPropertyValue('--ts-from-opacity')).toBe('');
});

it.each([false, true])('涟漪圆心和半径各自插值，减少动态时仅保留状态层，reduce=%s', (reduce) => {
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: reduce && q.includes('reduced-motion') }));
  const button = document.createElement('button');
  button.className = 'b3-button';
  document.body.append(button);
  rippleFeature.mount(context);
  button.dispatchEvent(new PointerEvent('pointerenter', { isPrimary: true }));
  const surface = button.querySelector<HTMLElement>('.theme-ripple-surface')!;
  const animate = vi.fn(() => ({ cancel: vi.fn() }));
  Object.defineProperty(surface, 'animate', { value: animate });
  button.dispatchEvent(new PointerEvent('pointerdown', { buttons: 1, isPrimary: true, clientX: 6, clientY: 12 }));
  expect(surface.classList.contains('pressed')).toBe(true);
  if (reduce) {
    expect(animate).not.toHaveBeenCalled();
    button.dispatchEvent(new PointerEvent('pointercancel', { buttons: 0, isPrimary: true }));
    button.textContent = 'Host redraw';
    button.dispatchEvent(new PointerEvent('pointerenter', { isPrimary: true }));
    expect(surface.parentNode).toBe(button);
    expect(surface.classList.contains('pressed')).toBe(false);
    return;
  }
  expect(animate).toHaveBeenCalledWith(
    expect.objectContaining({ translate: expect.any(Array) }),
    expect.objectContaining({ duration: 225, easing: 'linear' })
  );
  expect(animate).toHaveBeenCalledWith(
    expect.objectContaining({ scale: expect.any(Array) }),
    expect.objectContaining({ duration: 225, easing: 'cubic-bezier(0.4, 0, 0.2, 1)' })
  );
  disposables.clear();
  for (const { value } of animate.mock.results) expect(value.cancel).toHaveBeenCalledOnce();
});

it('数据库指示条没有主题变量时也使用 DefaultSpatial', () => {
  const { first, animate } = mountViews();
  first.querySelector<HTMLElement>('.item:last-child')!.click();
  expect(animate).toHaveBeenCalledWith(expect.any(Array), expect.objectContaining(springs['default-spatial']));
});

it('独立构建保留所有档位的时长和等间距 65 点采样', () => {
  for (const [name, { duration, easing }] of Object.entries(springs)) {
    expect(motionDefaults).toContain('--ts-motion-' + name + '-duration: ' + duration + 'ms;');
    expect(motionDefaults).toContain('--ts-motion-' + name + '-easing: ' + easing + ';');
    expect(easing.split(',')).toHaveLength(65);
  }
});

const motionStyle = resolve(process.cwd(), '../rem-craft-dev/src/tokens/m3/_motion.scss');
it.skipIf(!existsSync(motionStyle))('所有 WAAPI 兜底时长和 65 个采样点均与主题 CSS 一致', () => {
  const { css } = compile(motionStyle);
  for (const [name, { duration, easing }] of Object.entries(springs)) {
    expect(css).toContain(`--ts-motion-${name}-duration: ${duration}ms;`);
    expect(css).toContain(`--ts-motion-${name}-easing: ${easing};`);
  }
});
