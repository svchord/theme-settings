import { afterEach, describe, expect, it, vi } from 'vitest';
import { switchFeature } from '@/features/switch';
import { DisposableStore } from '@/lifecycle';
import { flushMicrotasks } from '../helpers/dom';

const disposables = new DisposableStore();

function mount() {
  switchFeature.mount({
    root: document.documentElement,
    options: {},
    disposables,
  });
}

describe('switchFeature', () => {
  afterEach(() => {
    disposables.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('在原 checkbox 后注入 CSS Anchor 视觉层，保留原生交互并在清理时还原', () => {
    document.body.innerHTML =
      '<label><span>开关</span><input class="b3-switch" type="checkbox" aria-label="开关"></label>';
    const input = document.querySelector<HTMLInputElement>('input')!;
    const label = input.parentElement!;
    const onChange = vi.fn();
    input.addEventListener('change', onChange);

    mount();

    expect(input.classList.contains('theme-switch--enhanced')).toBe(true);
    expect(label.style.position).toBe('relative');
    const anchorName = input.style.getPropertyValue('anchor-name');
    expect(anchorName).toMatch(/^--ts-switch-\d+$/);

    const visual = input.nextElementSibling as HTMLElement;
    expect(visual).toBeInstanceOf(HTMLSpanElement);
    expect(visual.matches('span.theme-switch[data-switch-owner]')).toBe(true);
    expect(visual.getAttribute('aria-hidden')).toBe('true');
    expect(visual.style.getPropertyValue('position-anchor')).toBe(anchorName);
    expect(visual.style.position).toBe('absolute');
    expect(visual.style.pointerEvents).toBe('none');
    expect(getComputedStyle(visual).position).toBe('absolute');
    expect(visual.style.left).toBe('');
    expect(visual.style.top).toBe('');
    expect(visual.style.width).toBe('');
    expect(visual.style.height).toBe('');
    expect(visual.querySelector('.theme-switch__state')).not.toBeNull();
    expect(visual.querySelector('.theme-switch__thumb .theme-switch__icon')).not.toBeNull();
    expect(visual.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 16 16');
    expect(visual.querySelector('path')?.getAttribute('d')).toBe(
      'M6.3667 12L2.5667 8.2L3.5167 7.25L6.3667 10.1L12.4833 3.9833L13.4333 4.9333L6.3667 12Z'
    );

    const styleEl = document.getElementById('theme-switch-anchor');
    expect(styleEl).not.toBeNull();
    expect(styleEl!.textContent).toContain('position: absolute');
    expect(styleEl!.textContent).toContain('top: anchor(top)');
    expect(styleEl!.textContent).toContain('left: anchor(left)');
    expect(styleEl!.textContent).toContain('width: anchor-size(width)');
    expect(styleEl!.textContent).toContain('height: anchor-size(height)');

    input.click();
    expect(input.checked).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(input.nextElementSibling).toBe(visual);

    disposables.clear();
    expect(input.classList.contains('theme-switch--enhanced')).toBe(false);
    expect(input.style.getPropertyValue('anchor-name')).toBe('');
    expect(label.querySelector('.theme-switch')).toBeNull();
    expect(label.style.position).toBe('');
    expect(input.checked).toBe(true);
    expect(document.getElementById('theme-switch-anchor')).toBeNull();
  });

  it('只接管控件语义的 checkbox，跳过其他类型和缺少父级的节点', () => {
    document.body.innerHTML =
      '<div><input class="b3-switch" type="text"><input class="b3-switch" type="checkbox" checked></div>';
    const [text, checkbox] = document.querySelectorAll<HTMLInputElement>('input');
    mount();

    expect(text?.classList.contains('theme-switch--enhanced')).toBe(false);
    expect(checkbox?.classList.contains('theme-switch--enhanced')).toBe(true);
    expect(document.querySelectorAll('.theme-switch')).toHaveLength(1);
    expect(checkbox?.checked).toBe(true);
  });

  it('CSS Anchor 契约：不读 offset*、不挂 ResizeObserver、不写像素坐标，resize/布局与相邻修复后关联保持', async () => {
    const constructed = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor() {
          constructed();
        }
        observe = vi.fn();
        unobserve = vi.fn();
        disconnect = vi.fn();
      }
    );
    document.body.innerHTML = '<div><label><input class="b3-switch" type="checkbox"></label></div>';
    const input = document.querySelector<HTMLInputElement>('input')!;
    const label = input.parentElement!;
    const measureSpy = vi.fn(() => {
      throw new Error('must not measure');
    });
    Object.defineProperties(input, {
      offsetLeft: { configurable: true, get: measureSpy },
      offsetTop: { configurable: true, get: measureSpy },
      offsetWidth: { configurable: true, get: measureSpy },
      offsetHeight: { configurable: true, get: measureSpy },
    });

    mount();
    const visual = input.nextElementSibling as HTMLElement;
    const expectAnchorContract = () => {
      expect(input.classList.contains('theme-switch--enhanced')).toBe(true);
      expect(input.nextElementSibling).toBe(visual);
      expect(visual.matches('span.theme-switch[data-switch-owner]')).toBe(true);
      const anchorName = input.style.getPropertyValue('anchor-name');
      expect(anchorName).toMatch(/^--ts-switch-\d+$/);
      expect(visual.style.getPropertyValue('position-anchor')).toBe(anchorName);
      expect(visual.style.left).toBe('');
      expect(visual.style.top).toBe('');
      expect(visual.style.width).toBe('');
      expect(visual.style.height).toBe('');
      expect(constructed).not.toHaveBeenCalled();
      expect(measureSpy).not.toHaveBeenCalled();
    };

    expectAnchorContract();

    // 窗口 resize 与布局类变化后仍是同一视觉节点与 anchor 关联
    window.dispatchEvent(new Event('resize'));
    label.classList.add('moved');
    await flushMicrotasks();
    expectAnchorContract();

    // 外部节点插到 input 与视觉层之间触发相邻修复：移回原节点且不写像素几何
    const inserted = document.createElement('em');
    input.after(inserted);
    window.dispatchEvent(new Event('resize'));
    await flushMicrotasks();
    expectAnchorContract();
    expect(visual.nextElementSibling).toBe(inserted);
  });

  it('动态挂载、插入节点复用原视觉节点，外部移除视觉层后恢复原 span', async () => {
    document.body.innerHTML = '<div><input class="b3-switch" type="checkbox"></div>';
    const parent = document.querySelector('div')!;
    const input = document.querySelector<HTMLInputElement>('input')!;
    mount();
    const originalVisual = input.nextElementSibling;
    const inserted = document.createElement('span');
    input.after(inserted);
    await flushMicrotasks();
    expect(input.nextElementSibling).toBe(originalVisual);
    expect(input.nextElementSibling?.matches('.theme-switch')).toBe(true);
    expect(input.nextElementSibling?.nextElementSibling).toBe(inserted);

    originalVisual!.remove();
    await flushMicrotasks();
    expect(input.nextElementSibling?.matches('.theme-switch')).toBe(true);
    expect(input.nextElementSibling).toBe(originalVisual);

    input.classList.remove('b3-switch');
    await flushMicrotasks();
    expect(parent.querySelector('.theme-switch')).toBeNull();
    expect(input.classList.contains('theme-switch--enhanced')).toBe(false);
    expect(input.style.getPropertyValue('anchor-name')).toBe('');

    input.classList.add('b3-switch');
    await flushMicrotasks();
    expect(parent.querySelector('.theme-switch')).not.toBeNull();
    expect(input.classList.contains('theme-switch--enhanced')).toBe(true);
  });

  it('外部 innerHTML 重建开关后在同一轮 microtask 内完成增强（不等 setTimeout）', async () => {
    document.body.innerHTML = '<div id="box"><input class="b3-switch" type="checkbox"></div>';
    mount();

    const boxElement = document.querySelector<HTMLElement>('#box')!;
    boxElement.innerHTML = '<label><input class="b3-switch" type="checkbox" checked></label>';
    const nextInput = boxElement.querySelector<HTMLInputElement>('input')!;
    expect(nextInput.classList.contains('theme-switch--enhanced')).toBe(false);

    await flushMicrotasks();

    expect(nextInput.classList.contains('theme-switch--enhanced')).toBe(true);
    expect(nextInput.nextElementSibling?.matches('span.theme-switch[data-switch-owner]')).toBe(true);
    expect(nextInput.nextElementSibling?.parentElement).toBe(nextInput.parentElement);
    expect(nextInput.style.getPropertyValue('anchor-name')).toMatch(/^--ts-switch-\d+$/);
    expect((nextInput.nextElementSibling as HTMLElement).style.getPropertyValue('position-anchor')).toBe(
      nextInput.style.getPropertyValue('anchor-name')
    );
  });

  it('同一父级多个开关各自独立 anchor-name，最后一个移除才还原父级 position', async () => {
    document.body.innerHTML =
      '<div style="position:static"><input class="b3-switch" type="checkbox"><input class="b3-switch" type="checkbox"></div>';
    const parent = document.querySelector('div')!;
    const [first, second] = document.querySelectorAll<HTMLInputElement>('input');
    mount();
    expect(parent.querySelectorAll('.theme-switch')).toHaveLength(2);
    expect(parent.style.position).toBe('relative');
    const firstAnchor = first!.style.getPropertyValue('anchor-name');
    const secondAnchor = second!.style.getPropertyValue('anchor-name');
    expect(firstAnchor).not.toBe('');
    expect(secondAnchor).not.toBe(firstAnchor);
    const secondVisual = second!.nextElementSibling;

    first!.remove();
    await flushMicrotasks();
    expect(parent.querySelectorAll('.theme-switch')).toHaveLength(1);
    expect(second!.nextElementSibling).toBe(secondVisual);
    expect(second!.style.getPropertyValue('anchor-name')).toBe(secondAnchor);
    expect(parent.style.position).toBe('relative');

    second!.remove();
    await flushMicrotasks();
    expect(parent.querySelectorAll('.theme-switch')).toHaveLength(0);
    expect(parent.style.position).toBe('static');
  });

  it('跨父移动开关时释放旧父级定位上下文并在新父级建立 relative', async () => {
    document.body.innerHTML = '<div id="a"><input class="b3-switch" type="checkbox"></div><div id="b"></div>';
    const parentA = document.getElementById('a')!;
    const parentB = document.getElementById('b')!;
    const input = document.querySelector<HTMLInputElement>('input')!;
    mount();
    const visual = input.nextElementSibling as HTMLElement;
    expect(parentA.style.position).toBe('relative');

    parentB.append(input);
    await flushMicrotasks();

    expect(input.nextElementSibling).toBe(visual);
    expect(visual.parentElement).toBe(parentB);
    expect(parentA.style.position).toBe('');
    expect(parentB.style.position).toBe('relative');
  });

  it('父级 position 仅补 static 定位上下文，保留 important、非 static 与宿主中途改写', () => {
    document.body.innerHTML = '<div style="position:static!important"><input class="b3-switch" type="checkbox"></div>';
    const importantParent = document.querySelector('div')!;
    mount();
    expect(importantParent.style.position).toBe('relative');
    disposables.clear();
    expect(importantParent.style.position).toBe('static');
    expect(importantParent.style.getPropertyPriority('position')).toBe('important');

    document.body.innerHTML = '<div style="position:static"><input class="b3-switch" type="checkbox"></div>';
    const hostEditedParent = document.querySelector('div')!;
    mount();
    expect(hostEditedParent.style.position).toBe('relative');
    hostEditedParent.style.position = 'absolute';
    disposables.clear();
    expect(hostEditedParent.style.position).toBe('absolute');

    document.body.innerHTML =
      '<div id="abs" style="position:absolute"><input class="b3-switch" type="checkbox"></div>' +
      '<div id="rel" style="position:relative"><input class="b3-switch" type="checkbox"></div>';
    const absParent = document.getElementById('abs')!;
    const relParent = document.getElementById('rel')!;
    mount();
    expect(absParent.style.position).toBe('absolute');
    expect(relParent.style.position).toBe('relative');
    disposables.clear();
    expect(absParent.style.position).toBe('absolute');
    expect(relParent.style.position).toBe('relative');
  });

  it('热重载只清理本插件残留的视觉层，保留宿主同名节点', () => {
    document.body.innerHTML =
      '<div><span class="theme-switch" data-switch-owner="old"><span class="theme-switch__thumb"></span></span>' +
      '<span class="theme-switch"></span><span data-switch-owner="other"></span>' +
      '<input class="b3-switch" type="checkbox"></div>';
    mount();
    expect(document.querySelectorAll('[data-switch-owner="old"]')).toHaveLength(0);
    expect(document.querySelectorAll('.theme-switch')).toHaveLength(2);
    disposables.clear();
    expect(document.querySelectorAll('.theme-switch')).toHaveLength(1);
    expect(document.querySelector('[data-switch-owner="other"]')).not.toBeNull();
  });

  it('原 anchor-name !important 清理时连同优先级还原，宿主中途接管不覆盖也不误删', async () => {
    document.body.innerHTML =
      '<label style="position:static!important"><input class="b3-switch" type="checkbox" style="anchor-name: --host-anchor !important"></label>';
    const input = document.querySelector<HTMLInputElement>('input')!;
    const label = input.parentElement!;
    mount();

    expect(input.style.getPropertyValue('anchor-name')).toMatch(/^--ts-switch-\d+$/);
    expect(input.style.getPropertyPriority('anchor-name')).toBe('');
    disposables.clear();

    expect(input.style.getPropertyValue('anchor-name')).toBe('--host-anchor');
    expect(input.style.getPropertyPriority('anchor-name')).toBe('important');
    expect(label.style.getPropertyValue('position')).toBe('static');
    expect(label.style.getPropertyPriority('position')).toBe('important');

    // 第二次接管后宿主中途改写 anchor-name 与父 position：卸载时保留宿主的写入
    document.body.innerHTML = '<div><input class="b3-switch" type="checkbox"></div>';
    const parent = document.querySelector('div')!;
    const second = document.querySelector<HTMLInputElement>('input')!;
    mount();
    expect(second.style.getPropertyValue('anchor-name')).not.toBe('');
    second.style.setProperty('anchor-name', '--host-took-over', 'important');
    parent.style.setProperty('position', 'fixed', 'important');
    disposables.clear();
    expect(second.style.getPropertyValue('anchor-name')).toBe('--host-took-over');
    expect(second.style.getPropertyPriority('anchor-name')).toBe('important');
    expect(parent.style.getPropertyValue('position')).toBe('fixed');
    expect(parent.style.getPropertyPriority('position')).toBe('important');
  });

  it('无关变更不重扫，相关变更最多一轮同步且实际增强/修复成功并收敛', async () => {
    document.body.innerHTML = '<div id="wrap"><label><input class="b3-switch" type="checkbox"></label></div>';
    const wrap = document.getElementById('wrap')!;
    const root = document.documentElement;
    const querySpy = vi.spyOn(root, 'querySelectorAll');
    const switchScans = () => querySpy.mock.calls.filter(([q]) => q === '.b3-switch').length;

    mount();
    querySpy.mockClear();

    await flushMicrotasks();
    expect(querySpy).not.toHaveBeenCalled();

    // 父级末尾无关兄弟与 root 下无关节点都不重扫
    const label = document.querySelector('label')!;
    label.append(document.createElement('em'));
    wrap.append(document.createElement('u'));
    await flushMicrotasks();
    expect(querySpy).not.toHaveBeenCalled();

    // 外部新增开关：最多一轮根级候选扫描且实际完成增强，随后收敛不自触发
    const external = document.createElement('input');
    external.type = 'checkbox';
    external.className = 'b3-switch';
    wrap.append(external);
    await flushMicrotasks();
    expect(switchScans()).toBeLessThanOrEqual(1);
    expect(external.classList.contains('theme-switch--enhanced')).toBe(true);
    expect(external.nextElementSibling?.matches('span.theme-switch[data-switch-owner]')).toBe(true);
    expect(external.style.getPropertyValue('anchor-name')).not.toBe('');
    querySpy.mockClear();
    await flushMicrotasks();
    expect(querySpy).not.toHaveBeenCalled();

    // 外部移走视觉 span：恢复原节点并收敛
    const externalSpan = external.nextElementSibling as HTMLElement;
    externalSpan.remove();
    await flushMicrotasks();
    expect(external.nextElementSibling).toBe(externalSpan);
    expect(switchScans()).toBeLessThanOrEqual(1);
    querySpy.mockClear();
    await flushMicrotasks();
    expect(querySpy).not.toHaveBeenCalled();
  });

  it('不支持 CSS Anchor 时跳过增强，不加隐藏类也不注入样式', () => {
    vi.spyOn(CSS, 'supports').mockImplementation((query: string) => !query.includes('anchor'));
    document.body.innerHTML = '<label><input class="b3-switch" type="checkbox"></label>';
    const input = document.querySelector<HTMLInputElement>('input')!;
    mount();

    expect(input.classList.contains('theme-switch--enhanced')).toBe(false);
    expect(input.style.getPropertyValue('anchor-name')).toBe('');
    expect(document.querySelector('.theme-switch')).toBeNull();
    expect(document.getElementById('theme-switch-anchor')).toBeNull();
  });
});
