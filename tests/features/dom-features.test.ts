import { afterEach, expect, it, vi } from 'vitest';
import { dialogIdFeature } from '@/features/dialog-id';
import { installProgressFeature } from '@/features/install-progress';
import { layoutCornersFeature } from '@/features/layout-corners';
import { scrollCapsuleFeature } from '@/features/scroll-capsule';
import { topbarLogoFeature } from '@/features/topbar-logo';
import type { ThemeFeature } from '@/features/types';
import { DisposableStore } from '@/lifecycle';

const root = document.documentElement;
const disposables = new DisposableStore();

function mount(feature: ThemeFeature, options: Record<string, unknown> = {}) {
  feature.mount({ root, options, disposables });
}

afterEach(() => {
  disposables.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  document.body.className = '';
  root.removeAttribute('data-test-hide');
  root.removeAttribute('data-frontend');
});

async function nextFrame() {
  await Promise.resolve();
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

function bounds(x: number, width: number, top = 0) {
  return new DOMRect(x, top, width, 100 - top);
}

it('已有容器异步挂载的嵌套弹窗也能识别', async () => {
  const wrapper = document.createElement('div');
  document.body.append(wrapper);
  mount(dialogIdFeature);
  wrapper.innerHTML = '<div class="b3-dialog"><div class="config__panel"></div></div>';
  await nextFrame();
  expect(wrapper.firstElementChild?.getAttribute('data-theme-dialog-id')).toBe('settings');
});

function box(element: Element, x: number, width: number, top = 0) {
  return vi.spyOn(element, 'getBoundingClientRect').mockReturnValue(bounds(x, width, top));
}

it.each([true, false])('两种顶栏布局均跟随分屏几何并忽略编辑内容变动，融合 %s', async (merged) => {
  document.body.classList.toggle('body--toolbar-hide', merged);
  document.body.innerHTML =
    '<div id="layouts"><div class="layout__center"><div><div class="layout-tab-container"></div></div></div></div><aside></aside>';
  const center = document.querySelector('.layout__center')!;
  const left = center.querySelector('.layout-tab-container')!;
  const measure = box(center, 0, 100);
  // 页签占据顶部 42px，内容顶边与窗格顶边不同。
  const tabHeight = 42;
  const leftBox = box(left, 0, 100, tabHeight);
  const leftPane = box(left.parentElement!, 0, 100);
  let notify!: () => void;
  const unobserve = vi.fn();
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        notify = callback;
      }
      observe = vi.fn();
      unobserve = unobserve;
      disconnect = vi.fn();
    }
  );
  mount(layoutCornersFeature);
  expect(left.getAttribute('data-theme-corners')).toBe('tl tr bl br');
  document.querySelector('aside')!.classList.add('hover');
  left.innerHTML = '<span style="color:red">typing</span>';
  await nextFrame();
  expect(measure).toHaveBeenCalledTimes(1);

  leftPane.mockReturnValue(bounds(0, 50));
  leftBox.mockReturnValue(bounds(0, 50, tabHeight));
  const pane = left.parentElement!.cloneNode(true) as HTMLElement;
  const right = pane.firstElementChild!;
  const rightPane = box(pane, 50, 50);
  const rightBox = box(right, 50, 50, tabHeight);
  center.append(pane);
  await nextFrame();
  expect(left.getAttribute('data-theme-corners')).toBe('tl bl');
  expect(right.getAttribute('data-theme-corners')).toBe('tr br');
  const query = vi.spyOn(center, 'querySelectorAll');
  rightPane.mockReturnValue(bounds(50, 35));
  rightBox.mockReturnValue(bounds(50, 35, tabHeight));
  notify();
  await nextFrame();
  expect(right.hasAttribute('data-theme-corners')).toBe(false);
  expect(query).not.toHaveBeenCalled();
  pane.remove();
  await nextFrame();
  expect(unobserve).toHaveBeenCalledWith(right);
  disposables.clear();
  expect(left.hasAttribute('data-theme-corners')).toBe(false);
});

it('更新当前弹窗及新插入的弹窗，避免遍历其他弹窗', async () => {
  document.body.innerHTML = '<div class="b3-dialog"><div class="config__panel"></div></div>';
  const first = document.querySelector('.b3-dialog')!;
  mount(dialogIdFeature);
  expect(first.getAttribute('data-theme-dialog-id')).toBe('settings');
  const query = vi.spyOn(first, 'querySelector');
  const second = document.createElement('div');
  second.className = 'b3-dialog';
  second.innerHTML =
    '<div class="b3-dialog__header">Note</div><div class="b3-dialog__content">Message</div><div class="b3-dialog__action"></div>';
  document.body.append(second);
  await nextFrame();
  expect(second.getAttribute('data-theme-dialog-notice')).toBe('true');
  expect(second.getAttribute('data-theme-dialog-actions')).toBe('present');
  second.querySelector('.b3-dialog__action')!.classList.add('fn__none');
  await nextFrame();
  expect(second.getAttribute('data-theme-dialog-actions')).toBe('none');

  second.querySelector('.b3-dialog__content')!.innerHTML = '<input class="document-title-dialog">';
  await nextFrame();
  expect(second.getAttribute('data-theme-dialog-id')).toBe('rename');
  expect(second.hasAttribute('data-theme-dialog-notice')).toBe(false);
  expect(query).not.toHaveBeenCalled();
  disposables.clear();
  expect(second.hasAttribute('data-theme-dialog-id')).toBe(false);
});

it('初始和动态扫描均跳过编辑器内的默认进度按钮，已挂载按钮移入时立即清理', async () => {
  document.body.innerHTML =
    '<div class="protyle-wysiwyg"><button class="b3-button--progress-text">25%</button></div><button class="b3-button--progress-text">50%</button>';
  const editor = document.querySelector('.protyle-wysiwyg')!;
  const button = document.body.lastElementChild!;
  mount(installProgressFeature);
  expect(editor.querySelector('.theme-install-progress')).toBeNull();
  expect(button.querySelector('.theme-install-progress')).not.toBeNull();
  editor.append(button);
  await nextFrame();
  expect(editor.querySelector('.theme-install-progress')).toBeNull();
  document.body.append(button);
  await nextFrame();
  expect(button.querySelector('.theme-install-progress')).not.toBeNull();
  button.remove();
  await nextFrame();
  expect(button.querySelector('.theme-install-progress')).toBeNull();
});

it('自定义安装进度选择器只挂载一次，宿主覆写文本后恢复同一指示器，取消时清理', async () => {
  mount(installProgressFeature, { selector: '.my-progress' });
  const button = document.createElement('button');
  document.body.append(button);
  button.classList.add('my-progress');
  button.textContent = '25%';
  await nextFrame();
  const indicator = button.querySelector('.theme-install-progress')!;
  expect(indicator).toBeTruthy();
  const path = indicator.querySelector('path')!;
  const initial = path.getAttribute('d');
  button.textContent = '50%';
  await nextFrame();
  expect(path.getAttribute('d')).not.toBe(initial);
  expect(button.querySelector('.theme-install-progress')).toBe(indicator);
  button.style.setProperty('--b3-progress', '0%');
  await nextFrame();
  expect(path.getAttribute('d')).toBe('');
  expect(button.querySelectorAll('.theme-install-progress')).toHaveLength(1);
  button.classList.remove('my-progress');
  await nextFrame();
  expect(button.querySelector('.theme-install-progress')).toBeNull();
  expect(button.textContent).toBe('50%');
});

it('桌面热区仅测量当前编辑器，关闭后解绑并可重新启用', async () => {
  root.setAttribute('data-frontend', 'browser-desktop');
  const media = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal('matchMedia', () => media);
  document.body.innerHTML = '<div class="protyle"><div class="protyle-scroll"></div></div>'.repeat(2);
  const [first, second] = document.querySelectorAll('.protyle');
  const [a, b] = document.querySelectorAll('.protyle-scroll');
  const aBox = box(first, 0, 100);
  const bBox = box(second, 0, 100);
  box(a, 80, 15);
  box(b, 80, 15);
  mount(scrollCapsuleFeature, { hoverAttribute: 'data-test-hide' });
  const move = async (node: Element) => {
    node.dispatchEvent(new PointerEvent('pointermove', { clientX: 90, clientY: 20, bubbles: true }));
    await nextFrame();
  };
  await move(first);
  expect(a.classList.contains('theme-scroll--hover')).toBe(true);
  expect(bBox).not.toHaveBeenCalled();
  await move(second);
  expect(a.classList.contains('theme-scroll--hover')).toBe(false);
  expect(b.classList.contains('theme-scroll--hover')).toBe(true);
  root.setAttribute('data-test-hide', 'off');
  await Promise.resolve();
  expect(b.classList.contains('theme-scroll--hover')).toBe(false);
  await move(first);
  expect(aBox).toHaveBeenCalledTimes(1);
  root.removeAttribute('data-test-hide');
  await Promise.resolve();
  await move(first);
  expect(a.classList.contains('theme-scroll--hover')).toBe(true);
  disposables.clear();
  expect(a.classList.contains('theme-scroll--hover')).toBe(false);
});

it('桌面热区关闭时移动端收起和操作保留仍然生效', async () => {
  root.setAttribute('data-frontend', 'browser-mobile');
  const media = Object.assign(new EventTarget(), { matches: false });
  vi.stubGlobal('matchMedia', () => media);
  document.body.innerHTML = '<div class="protyle-scroll"></div>';
  const capsule = document.body.firstElementChild!;
  root.setAttribute('data-test-hide', 'off');
  mount(scrollCapsuleFeature, { hoverAttribute: 'data-test-hide' });
  document.body.classList.add('mobile-chrome--hidden');
  await Promise.resolve();
  expect(capsule.classList.contains('theme-scroll--hidden')).toBe(true);
  capsule.dispatchEvent(new Event('pointerdown', { bubbles: true }));
  expect(capsule.classList.contains('theme-scroll--hidden')).toBe(false);
  document.body.dispatchEvent(new Event('touchmove', { bubbles: true }));
  expect(capsule.classList.contains('theme-scroll--hidden')).toBe(true);
  disposables.clear();
  expect(capsule.classList.contains('theme-scroll--hidden')).toBe(false);
});

it('顶栏思源图标独占工具栏首位，宿主清空或重建工具栏后补回，关闭时移除', async () => {
  document.body.innerHTML =
    '<div id="toolbar" class="toolbar"><div id="barMainMenu" class="toolbar__item"></div></div>';
  mount(topbarLogoFeature);
  const toolbar = document.getElementById('toolbar')!;
  const slot = toolbar.firstElementChild!;
  expect(slot.className).toBe('theme-topbar-logo');
  expect(slot.getAttribute('aria-hidden')).toBe('true');
  const use = slot.querySelector('use')!;
  expect(use.getAttribute('href')).toBe('#iconSiYuan');
  expect(use.getAttributeNS('http://www.w3.org/1999/xlink', 'href')).toBe('#iconSiYuan');
  expect(toolbar.querySelectorAll('.theme-topbar-logo')).toHaveLength(1);

  toolbar.innerHTML = '<div id="barMainMenu" class="toolbar__item"></div>';
  await nextFrame();
  expect(toolbar.firstElementChild?.classList.contains('theme-topbar-logo')).toBe(true);
  expect(toolbar.querySelectorAll('.theme-topbar-logo')).toHaveLength(1);

  toolbar.remove();
  const next = document.createElement('div');
  next.id = 'toolbar';
  next.innerHTML = '<div id="barMainMenu" class="toolbar__item"></div>';
  document.body.append(next);
  await nextFrame();
  expect(next.firstElementChild?.classList.contains('theme-topbar-logo')).toBe(true);

  disposables.clear();
  expect(document.querySelector('.theme-topbar-logo')).toBeNull();
});
