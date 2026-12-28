import { afterEach, describe, expect, it, vi } from 'vitest';
import { switchFeature } from '@/features/switch';
import { DisposableStore } from '@/lifecycle';

const disposables = new DisposableStore();

function mount() {
  switchFeature.mount({
    root: document.documentElement,
    options: {},
    disposables,
  });
}

async function waitForSync() {
  await Promise.resolve();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}

function box(input: HTMLInputElement, left: number, top: number, width: number, height: number) {
  Object.defineProperties(input, {
    offsetLeft: { configurable: true, get: () => left },
    offsetTop: { configurable: true, get: () => top },
    offsetWidth: { configurable: true, get: () => width },
    offsetHeight: { configurable: true, get: () => height },
  });
}

describe('switchFeature', () => {
  afterEach(() => {
    disposables.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('在原 checkbox 后注入视觉层，保留原生交互并在清理时还原', () => {
    document.body.innerHTML =
      '<label><span>开关</span><input class="b3-switch" type="checkbox" aria-label="开关"></label>';
    const input = document.querySelector<HTMLInputElement>('input')!;
    const label = input.parentElement!;
    const onChange = vi.fn();
    input.addEventListener('change', onChange);
    box(input, 12, 8, 39, 24);

    mount();

    expect(input.classList.contains('theme-switch--enhanced')).toBe(true);
    expect(label.style.position).toBe('relative');
    const visual = input.nextElementSibling;
    expect(visual).toBeInstanceOf(HTMLSpanElement);
    expect(visual?.matches('span.theme-switch[data-switch-owner]')).toBe(true);
    expect(visual?.getAttribute('aria-hidden')).toBe('true');
    expect((visual as HTMLElement).style.cssText).toContain('position: absolute');
    expect((visual as HTMLElement).style.cssText).toContain('pointer-events: none');
    expect((visual as HTMLElement).style.left).toBe('12px');
    expect((visual as HTMLElement).style.top).toBe('8px');
    expect((visual as HTMLElement).style.width).toBe('39px');
    expect((visual as HTMLElement).style.height).toBe('24px');
    expect(visual?.querySelector('.theme-switch__state')).not.toBeNull();
    expect(visual?.querySelector('.theme-switch__thumb .theme-switch__icon')).not.toBeNull();
    expect(visual?.querySelector('svg')?.getAttribute('viewBox')).toBe('0 0 16 16');
    expect(visual?.querySelector('path')?.getAttribute('d')).toBe(
      'M6.3667 12L2.5667 8.2L3.5167 7.25L6.3667 10.1L12.4833 3.9833L13.4333 4.9333L6.3667 12Z'
    );

    input.click();
    expect(input.checked).toBe(true);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(input.nextElementSibling).toBe(visual);

    disposables.clear();
    expect(input.classList.contains('theme-switch--enhanced')).toBe(false);
    expect(label.querySelector('.theme-switch')).toBeNull();
    expect(label.style.position).toBe('');
    expect(input.checked).toBe(true);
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

  it('窗口尺寸变化时重新测量布局位置和大小', async () => {
    document.body.innerHTML = '<div><input class="b3-switch" type="checkbox"></div>';
    const input = document.querySelector<HTMLInputElement>('input')!;
    let left = 4;
    let top = 6;
    let width = 39;
    let height = 24;
    Object.defineProperties(input, {
      offsetLeft: { configurable: true, get: () => left },
      offsetTop: { configurable: true, get: () => top },
      offsetWidth: { configurable: true, get: () => width },
      offsetHeight: { configurable: true, get: () => height },
    });
    mount();
    const visual = document.querySelector<HTMLElement>('.theme-switch')!;

    left = 30;
    top = 14;
    width = 52;
    height = 32;
    window.dispatchEvent(new Event('resize'));
    await waitForSync();

    expect(visual.style.left).toBe('30px');
    expect(visual.style.top).toBe('14px');
    expect(visual.style.width).toBe('52px');
    expect(visual.style.height).toBe('32px');
  });

  it('动态挂载、插入节点和外部移除视觉层后保持相邻关系', async () => {
    document.body.innerHTML = '<div><input class="b3-switch" type="checkbox"></div>';
    const parent = document.querySelector('div')!;
    const input = document.querySelector<HTMLInputElement>('input')!;
    mount();
    const inserted = document.createElement('span');
    input.after(inserted);
    await waitForSync();
    expect(input.nextElementSibling?.matches('.theme-switch')).toBe(true);
    expect(input.nextElementSibling?.nextElementSibling).toBe(inserted);

    input.nextElementSibling?.remove();
    await waitForSync();
    expect(input.nextElementSibling?.matches('.theme-switch')).toBe(true);

    input.classList.remove('b3-switch');
    await waitForSync();
    expect(parent.querySelector('.theme-switch')).toBeNull();
    expect(input.classList.contains('theme-switch--enhanced')).toBe(false);

    input.classList.add('b3-switch');
    await waitForSync();
    expect(parent.querySelector('.theme-switch')).not.toBeNull();
    expect(input.classList.contains('theme-switch--enhanced')).toBe(true);
  });

  it('同一父级多个开关共用定位容器，移除最后一个才恢复父级定位', async () => {
    document.body.innerHTML =
      '<div style="position:static"><input class="b3-switch" type="checkbox"><input class="b3-switch" type="checkbox"></div>';
    const parent = document.querySelector('div')!;
    const first = document.querySelectorAll<HTMLInputElement>('input')[0]!;
    const second = document.querySelectorAll<HTMLInputElement>('input')[1]!;
    mount();
    expect(parent.querySelectorAll('.theme-switch')).toHaveLength(2);
    expect(parent.style.position).toBe('relative');

    first.remove();
    await waitForSync();
    expect(parent.querySelectorAll('.theme-switch')).toHaveLength(1);
    expect(parent.style.position).toBe('relative');

    second.remove();
    await waitForSync();
    expect(parent.querySelectorAll('.theme-switch')).toHaveLength(0);
    expect(parent.style.position).toBe('static');
  });

  it('清理保留宿主修改过的定位，恢复接管前的 important', () => {
    document.body.innerHTML = '<div style="position:static!important"><input class="b3-switch" type="checkbox"></div>';
    const parent = document.querySelector('div')!;
    mount();
    expect(parent.style.position).toBe('relative');
    disposables.clear();
    expect(parent.style.position).toBe('static');
    expect(parent.style.getPropertyPriority('position')).toBe('important');

    document.body.innerHTML = '<div style="position:static"><input class="b3-switch" type="checkbox"></div>';
    const hostParent = document.querySelector('div')!;
    mount();
    hostParent.style.position = 'absolute';
    disposables.clear();
    expect(hostParent.style.position).toBe('absolute');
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

  it('ResizeObserver 监听与清理跟随视觉层', () => {
    const observe = vi.fn();
    const unobserve = vi.fn();
    const disconnect = vi.fn();
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe = observe;
        unobserve = unobserve;
        disconnect = disconnect;
      }
    );
    document.body.innerHTML = '<div><input class="b3-switch" type="checkbox"></div>';
    const parent = document.querySelector('div')!;
    const input = document.querySelector<HTMLInputElement>('input')!;
    mount();
    expect(observe).toHaveBeenCalledWith(input);
    expect(observe).toHaveBeenCalledWith(parent);
    expect(disconnect).not.toHaveBeenCalled();
    disposables.clear();
    expect(unobserve).toHaveBeenCalledWith(input);
    expect(unobserve).toHaveBeenCalledWith(parent);
    expect(disconnect).toHaveBeenCalledTimes(1);
  });
});
