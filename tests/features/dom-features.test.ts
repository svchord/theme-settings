import { afterEach, expect, it, vi } from 'vitest';
import { dialogIdFeature } from '@/features/dialog-id';
import { installProgressFeature } from '@/features/install-progress';
import { layoutCornersFeature } from '@/features/layout-corners';
import { scrollCapsuleFeature } from '@/features/scroll-capsule';
import { topbarLogoFeature } from '@/features/topbar-logo';
import type { ThemeFeature } from '@/features/types';
import { DisposableStore } from '@/lifecycle';
import { flushMicrotasks, nextFrame } from '../helpers/dom';
import { trackNativeObservers } from '../helpers/observers';

const root = document.documentElement;
const disposables = new DisposableStore();

function mount(feature: ThemeFeature, options: Record<string, unknown> = {}) {
  feature.mount({ root, options, disposables });
}

afterEach(() => {
  disposables.clear();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  document.body.className = '';
  root.removeAttribute('data-test-hide');
  root.removeAttribute('data-frontend');
});

function bounds(x: number, width: number, top = 0) {
  return new DOMRect(x, top, width, 100 - top);
}

it('dialog-id 连续 100 轮创建移除弹窗后活跃观察器与帧回到基线，卸载清属性且脱离再写无响应', async () => {
  vi.useFakeTimers();
  const tracking = trackNativeObservers();
  mount(dialogIdFeature);
  await vi.advanceTimersByTimeAsync(20);
  const baseline = tracking.active.size;
  expect(baseline).toBeGreaterThan(0);

  for (let i = 0; i < 100; i++) {
    const dialog = document.createElement('div');
    dialog.className = 'b3-dialog';
    dialog.dataset.index = String(i);
    dialog.innerHTML =
      '<div class="b3-dialog__header">标题</div><div class="b3-dialog__content">提示</div><div class="b3-dialog__action"></div>';
    document.body.append(dialog);
    await vi.advanceTimersByTimeAsync(20);
    expect(dialog.getAttribute('data-theme-dialog-notice')).toBe('true');
    expect(dialog.getAttribute('data-theme-dialog-actions')).toBe('present');

    dialog.remove();
    await vi.advanceTimersByTimeAsync(20);
    expect(tracking.active.size).toBe(baseline);
    expect(vi.getTimerCount()).toBe(0);
    expect(dialog.hasAttribute('data-theme-dialog-notice')).toBe(false);
    expect(dialog.hasAttribute('data-theme-dialog-actions')).toBe(false);
    expect(dialog.hasAttribute('data-theme-dialog-id')).toBe(false);

    dialog.className = 'b3-dialog changed';
    dialog.innerHTML = '<div class="config__panel"></div>';
    dialog.setAttribute('data-key', String(i));
    await vi.advanceTimersByTimeAsync(20);
    expect(dialog.hasAttribute('data-theme-dialog-id')).toBe(false);
    expect(dialog.hasAttribute('data-theme-dialog-notice')).toBe(false);
    expect(dialog.hasAttribute('data-theme-dialog-actions')).toBe(false);
    expect(tracking.active.size).toBe(baseline);
  }

  disposables.clear();
  expect(tracking.active.size).toBe(0);
  expect(vi.getTimerCount()).toBe(0);
});

it('嵌套弹窗内层变动正常一帧更新且不影响无关弹窗，卸载取消尚未执行的 rAF 帧', async () => {
  document.body.innerHTML =
    '<div class="b3-dialog" id="outer"><div class="b3-dialog__content"><div class="b3-dialog" id="inner"><div class="b3-dialog__content">纯文本</div></div></div></div>' +
    '<div class="b3-dialog" id="unrelated"><div class="config__panel"></div></div>';
  const inner = document.getElementById('inner')!;
  const unrelated = document.getElementById('unrelated')!;
  const unrelatedQuery = vi.spyOn(unrelated, 'querySelector');
  mount(dialogIdFeature);
  expect(document.getElementById('outer')!.hasAttribute('data-theme-dialog-actions')).toBe(true);
  expect(inner.hasAttribute('data-theme-dialog-actions')).toBe(true);
  unrelatedQuery.mockClear();

  inner.querySelector('.b3-dialog__content')!.innerHTML = '<div class="template-manager"></div>';
  await nextFrame();
  expect(inner.getAttribute('data-theme-dialog-id')).toBe('template-manager');
  expect(unrelatedQuery).not.toHaveBeenCalled();

  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame'] });
  const rafSpy = vi.spyOn(globalThis, 'requestAnimationFrame');
  const cancelSpy = vi.spyOn(globalThis, 'cancelAnimationFrame');
  try {
    inner.removeAttribute('data-theme-dialog-id');
    inner.querySelector('.b3-dialog__content')!.innerHTML = '<div class="export-md__content"></div>';
    await flushMicrotasks();

    // 只刷新微任务：rAF 已入队但尚未执行，尚未打标
    expect(inner.hasAttribute('data-theme-dialog-id')).toBe(false);
    expect(rafSpy).toHaveBeenCalledTimes(1);
    const pendingFrame = rafSpy.mock.results[0]!.value as number;
    expect(cancelSpy).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    disposables.clear();
    expect(cancelSpy.mock.calls.some(([id]) => id === pendingFrame)).toBe(true);
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(100);
    for (const el of document.querySelectorAll('.b3-dialog')) {
      expect(el.hasAttribute('data-theme-dialog-id')).toBe(false);
      expect(el.hasAttribute('data-theme-dialog-notice')).toBe(false);
      expect(el.hasAttribute('data-theme-dialog-actions')).toBe(false);
    }
    expect(unrelatedQuery).not.toHaveBeenCalled();
    expect(rafSpy).toHaveBeenCalledTimes(1);
  } finally {
    rafSpy.mockRestore();
    cancelSpy.mockRestore();
    vi.useRealTimers();
  }
});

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

it('自定义安装进度选择器响应祖先 class 变化，仅在受影响祖先子树内重挂与卸载', async () => {
  document.body.innerHTML =
    '<div id="hostA"><button id="btnA" class="my-progress">10%</button></div>' +
    '<div id="hostB" class="active-host"><button id="btnB" class="my-progress">20%</button></div>';
  mount(installProgressFeature, { selector: '.active-host .my-progress' });
  const btnA = document.getElementById('btnA')!;
  const btnB = document.getElementById('btnB')!;
  expect(btnA.querySelector('.theme-install-progress')).toBeNull();
  expect(btnB.querySelector('.theme-install-progress')).not.toBeNull();

  const hostA = document.getElementById('hostA')!;
  const hostB = document.getElementById('hostB')!;
  hostA.classList.add('active-host');
  hostB.classList.remove('active-host');
  await nextFrame();
  expect(btnA.querySelector('.theme-install-progress')).not.toBeNull();
  expect(btnB.querySelector('.theme-install-progress')).toBeNull();
});

it('自定义进度选择器命中 span 时不把自身指示器当目标递归挂载，动态新增与卸载正常', async () => {
  const hostRoot = document.createElement('div');
  document.body.append(hostRoot);
  hostRoot.innerHTML = '<div class="scope"><span id="s0">25%</span></div>';
  const store = new DisposableStore();
  try {
    installProgressFeature.mount({ root: hostRoot, disposables: store, options: { selector: '.scope span' } });
    // 有限次微任务：旧版递归在第 1 轮断言即失败，finally 负责彻底断开避免测试进程悬挂
    for (let i = 0; i < 6; i++) {
      await Promise.resolve();
      expect(hostRoot.querySelectorAll('.theme-install-progress')).toHaveLength(1);
    }
    expect(hostRoot.querySelector('#s0')!.textContent).toBe('25%');

    const added = document.createElement('span');
    added.id = 's1';
    added.textContent = '60%';
    hostRoot.querySelector('.scope')!.append(added);
    for (let i = 0; i < 6; i++) {
      await Promise.resolve();
      expect(hostRoot.querySelectorAll('.theme-install-progress')).toHaveLength(2);
    }
    expect(added.querySelectorAll('.theme-install-progress')).toHaveLength(1);
  } finally {
    store.dispose();
  }
  expect(hostRoot.querySelectorAll('.theme-install-progress')).toHaveLength(0);
  expect(hostRoot.querySelector('#s0')!.textContent).toBe('25%');
});

it('默认进度选择器跳过已有编辑器内部新增子树的后代扫描，已挂载按钮移入深层编辑器仍清理', async () => {
  document.body.innerHTML =
    '<div class="protyle-wysiwyg"><p id="p"></p></div><button id="out" class="b3-button--progress-text">50%</button>';
  const store = new DisposableStore();
  try {
    installProgressFeature.mount({ root, disposables: store, options: {} });
    const outsideButton = document.getElementById('out') as HTMLButtonElement;
    expect(outsideButton.querySelector('.theme-install-progress')).not.toBeNull();

    const section = document.createElement('section');
    section.innerHTML = Array.from(
      { length: 250 },
      (_, i) => `<div class="block"><button class="b3-button--progress-text">${i}%</button></div>`
    ).join('');
    const sectionQuery = vi.spyOn(section, 'querySelectorAll');
    document.getElementById('p')!.append(section);
    await flushMicrotasks();

    // 断言必须在手动调用 section.querySelectorAll 之前
    expect(sectionQuery).not.toHaveBeenCalled();
    expect(section.querySelectorAll('.theme-install-progress')).toHaveLength(0);

    section.append(outsideButton);
    await flushMicrotasks();
    expect(outsideButton.querySelector('.theme-install-progress')).toBeNull();
  } finally {
    store.dispose();
  }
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
