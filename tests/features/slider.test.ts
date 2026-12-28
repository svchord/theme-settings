import { afterEach, describe, expect, it, vi } from 'vitest';
import { VARS_CHANGED_EVENT } from '@/apply/applier';
import { sliderFeature } from '@/features/slider';
import { DisposableStore } from '@/lifecycle';
import { afterMacrotask } from '../helpers/dom';

const disposables = new DisposableStore();

function mount(options = {}) {
  sliderFeature.mount({
    root: document.documentElement,
    options,
    disposables,
  });
}

// slider 根级同步由 setTimeout 定时器调度，以下同步断言统一显式等待一次 afterMacrotask。

describe('sliderFeature', () => {
  afterEach(() => {
    disposables.clear();
    document.documentElement.removeAttribute('data-theme-mode');
    document.body.innerHTML = '';
  });

  /* --slider-ratio 写在 input 的父级上：两段轨道和视觉 thumb 是 input 的
   * 兄弟元素，只能从父级继承，写在自己身上它们读不到。 */
  it('按原生 value 把 --slider-ratio 写到父级，并在 input 时更新', () => {
    /* 每个 input 独占一个父级：几何变量挂在父级上，共用一个父级会互相覆盖。 */
    document.body.innerHTML =
      '<div><input class="b3-slider" type="range" min="9" max="72" value="16"></div>' +
      '<div><input class="b3-slider" type="range" min="0" max="100" value="50"></div>';
    mount();
    const [first, second] = document.querySelectorAll<HTMLInputElement>('.b3-slider');
    const firstHost = first?.parentElement;
    const secondHost = second?.parentElement;

    expect(firstHost?.style.getPropertyValue('--slider-ratio')).toBe((7 / 63).toFixed(4));
    expect(secondHost?.style.getPropertyValue('--slider-ratio')).toBe('0.5000');
    expect(first?.classList.contains('theme-slider--enhanced')).toBe(true);
    expect(document.querySelectorAll('.theme-slider-thumb-visual')).toHaveLength(2);

    if (!first || !firstHost) throw new Error('missing slider');
    first.value = '72';
    first.dispatchEvent(new Event('input', { bubbles: true }));
    expect(firstHost.style.getPropertyValue('--slider-ratio')).toBe('1.0000');
    disposables.clear();
    expect(firstHost.style.getPropertyValue('--slider-ratio')).toBe('');
    expect(first.classList.contains('theme-slider--enhanced')).toBe(false);
    expect(document.querySelectorAll('.theme-slider-thumb-visual')).toHaveLength(0);
  });

  /* 颜色镜像到父级的 --slider-color，主题再从那里取；thumb 自己不写内联颜色。 */
  it('取色预览和标签更新不扫描整页滑块', async () => {
    document.body.innerHTML =
      '<div class="theme-settings-color-panel"><div><input class="b3-slider" type="range" value="2"></div></div>';
    mount();
    await afterMacrotask();
    const input = document.querySelector('input')!;
    const scan = vi.spyOn(document.documentElement, 'querySelectorAll');
    try {
      input.value = '99';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.parentElement!.setAttribute('aria-label', '99');
      await afterMacrotask();
      expect(scan).not.toHaveBeenCalled();
      expect(input.parentElement!.style.getPropertyValue('--slider-ratio')).toBe('0.9900');
    } finally {
      scan.mockRestore();
    }
  });

  it('普通滑块输入后，其余滑块的颜色也会重读', async () => {
    document.body.innerHTML =
      '<div><input class="b3-slider" type="range" min="0" max="10" value="5" style="color: rgb(1, 2, 3)"></div>' +
      '<div><input class="b3-slider" type="range" min="0" max="10" value="5" style="color: rgb(1, 2, 3)"></div>';
    mount();
    const [first, second] = document.querySelectorAll<HTMLInputElement>('.b3-slider');
    if (!first || !second) throw new Error('missing sliders');
    const secondHost = second.parentElement;

    // 插件在捕获阶段收到 input，面板在目标阶段才更新调色板。
    first.addEventListener('input', () => {
      second.style.color = 'rgb(9, 9, 9)';
    });
    first.dispatchEvent(new Event('input', { bubbles: true }));
    await afterMacrotask();
    expect(secondHost?.style.getPropertyValue('--slider-color')).toBe('rgb(9, 9, 9)');
  });

  it('变量重写后重读计算颜色，--slider-color 跟随换色', async () => {
    document.body.innerHTML =
      '<div class="config-range__desktop b3-tooltips" aria-label="5"><input class="b3-slider" type="range" min="0" max="10" value="5" style="color: rgb(1, 2, 3)"></div>';
    mount();
    const input = document.querySelector<HTMLInputElement>('.b3-slider');
    if (!input) throw new Error('missing slider');
    const host = input.parentElement;
    if (!host) throw new Error('missing host');
    expect(host.style.getPropertyValue('--slider-color')).toBe('rgb(1, 2, 3)');

    // 换种子色只重写变量样式表，不改滑块属性；颜色必须靠广播事件重读。
    input.style.color = 'rgb(4, 5, 6)';
    document.dispatchEvent(new CustomEvent(VARS_CHANGED_EVENT));
    await afterMacrotask();
    expect(host.style.getPropertyValue('--slider-color')).toBe('rgb(4, 5, 6)');
  });

  it('自定义选择器跟随整组移动、祖先类名和数据属性变化', async () => {
    document.body.innerHTML =
      '<section class="enhance" data-on><div><input class="b3-slider" type="range"></div></section><article data-on></article>';
    const group = document.querySelector('div')!;
    const parent = document.querySelector('article')!;
    mount({ selector: '.enhance[data-on] .b3-slider' });
    expect(group.querySelectorAll('.theme-slider-track')).toHaveLength(2);
    parent.append(group);
    await afterMacrotask();
    expect(group.querySelector('.theme-slider-track')).toBeNull();
    parent.classList.add('enhance');
    await afterMacrotask();
    expect(group.querySelectorAll('.theme-slider-track')).toHaveLength(2);
    parent.removeAttribute('data-on');
    await afterMacrotask();
    expect(group.querySelector('.theme-slider-track')).toBeNull();
  });

  it('因装饰导致选择器失配的滑块，移到兼容容器后恢复增强', async () => {
    document.body.innerHTML = '<div><input type="range"></div><section></section>';
    const input = document.querySelector('input')!;
    mount({ selector: 'input:only-child, section input' });
    await afterMacrotask();
    expect(document.querySelector('.theme-slider-track')).toBeNull();
    document.querySelector('section')!.append(input);
    await afterMacrotask();
    expect(document.querySelectorAll('.theme-slider-track')).toHaveLength(2);
  });

  it('清理时保留宿主新写的值和优先级，恢复接管前的 important', () => {
    document.body.innerHTML =
      '<div style="position:static!important;--slider-ratio:0.2!important"><input class="b3-slider" type="range"></div>';
    const { style } = document.querySelector('div')!;
    mount();
    style.setProperty('--slider-x', '21px');
    style.setProperty('--slider-y', style.getPropertyValue('--slider-y'), 'important');
    disposables.clear();
    expect(style.getPropertyValue('--slider-x')).toBe('21px');
    expect(style.getPropertyPriority('--slider-y')).toBe('important');
    expect(style.getPropertyValue('--slider-ratio')).toBe('0.2');
    expect(style.getPropertyPriority('--slider-ratio')).toBe('important');
    expect(style.position).toBe('static');
    expect(style.getPropertyPriority('position')).toBe('important');
  });

  it('不再匹配选择器时移除装饰，重新匹配时恢复', async () => {
    document.body.innerHTML = '<div><input type="range" max="10" value="5"></div>';
    mount({ selector: 'input[type="range"][max="10"]' });
    const input = document.querySelector('input')!;
    expect(input.classList.contains('theme-slider--enhanced')).toBe(true);
    input.max = '100';
    await afterMacrotask();
    expect(input.classList.contains('theme-slider--enhanced')).toBe(false);
    expect(document.querySelector('.theme-slider-track')).toBeNull();
    expect(input.parentElement!.style.getPropertyValue('--slider-ratio')).toBe('');
    input.max = '10';
    await afterMacrotask();
    expect(input.classList.contains('theme-slider--enhanced')).toBe(true);
  });

  it.each(['input:only-child', 'input:not(.theme-slider--enhanced)'])(
    '装饰会破坏选择器 %s 时保留原生滑块，不反复挂载',
    async (selector) => {
      vi.useFakeTimers();
      try {
        document.body.innerHTML = '<div><input type="range"></div>';
        mount({ selector });
        await vi.advanceTimersByTimeAsync(30);
        expect(vi.getTimerCount()).toBe(0);
        expect(document.querySelector('.theme-slider--enhanced, .theme-slider-track')).toBeNull();
        expect(document.querySelector('input')!.parentElement!.style.getPropertyValue('--slider-ratio')).toBe('');
      } finally {
        disposables.clear();
        vi.useRealTimers();
      }
    }
  );

  it('同级滑块失去或恢复匹配时，重新判断父级能否独占', async () => {
    document.body.innerHTML = '<div><input type="range" class="b3-slider"><input type="range" class="b3-slider"></div>';
    mount();
    const [first, second] = document.querySelectorAll('input');
    second.classList.remove('b3-slider');
    await afterMacrotask();
    expect(first.classList.contains('theme-slider--enhanced')).toBe(true);
    second.classList.add('b3-slider');
    await afterMacrotask();
    expect(document.querySelectorAll('.theme-slider--enhanced')).toHaveLength(0);
    second.type = 'text';
    await afterMacrotask();
    expect(first.classList.contains('theme-slider--enhanced')).toBe(true);
    expect(second.classList.contains('theme-slider--enhanced')).toBe(false);
  });

  it('同级多个滑块退回原生，移动至独立父级后分别增强', async () => {
    document.body.innerHTML = '<div><input class="b3-slider" type="range" min="0" max="10" value="5"></div>';
    mount();
    const first = document.querySelector('input')!;
    const added = document.createElement('input');
    added.className = 'b3-slider';
    added.type = 'range';
    added.min = '0';
    added.max = '10';
    added.value = '2';
    first.parentElement!.append(added);
    await afterMacrotask();
    first.dispatchEvent(new Event('input', { bubbles: true }));
    expect(document.querySelectorAll('.theme-slider--enhanced')).toHaveLength(0);
    expect(document.querySelectorAll('.theme-slider-thumb-visual')).toHaveLength(0);
    document.body.append(added);
    await afterMacrotask();
    expect(added.classList.contains('theme-slider--enhanced')).toBe(true);
    expect(document.querySelectorAll('.theme-slider-thumb-visual')).toHaveLength(2);
    expect(first.parentElement!.style.getPropertyValue('--slider-ratio')).toBe('0.5000');
    expect(added.parentElement!.style.getPropertyValue('--slider-ratio')).toBe('0.2000');
  });

  /* 思源的 setCurrentIndex 只写 input.value，不派发事件、也不改 value 属性，
   * 随后紧跟 updateLabel() 把 "Blocks a/b" 写进滚动条容器的 aria-label。
   * 旧实现只监听 input/change，于是点上下按钮后文档滚到底了、手柄还停在原处。 */
  it('宿主的 aria-label 更新会带动 --slider-ratio 重算', async () => {
    document.body.innerHTML =
      '<div class="protyle-scroll__bar" aria-label="Blocks 20/20"><input class="b3-slider" type="range" min="1" max="20" value="20"></div>';
    mount();
    const input = document.querySelector<HTMLInputElement>('.b3-slider');
    const bar = document.querySelector<HTMLElement>('.protyle-scroll__bar');
    if (!input || !bar) throw new Error('missing slider');
    expect(bar.style.getPropertyValue('--slider-ratio')).toBe('1.0000');

    // 复刻 setCurrentIndex：先写 value，再写 aria-label，全程不派发事件。
    input.value = '1';
    bar.setAttribute('aria-label', 'Blocks 1/20');
    await afterMacrotask();
    expect(bar.style.getPropertyValue('--slider-ratio')).toBe('0.0000');
  });

  it('热重载只清理本插件残留的装饰，保留宿主标记和同名元素', () => {
    document.body.innerHTML =
      '<div><input class="b3-slider" type="range" data-slider-owner="host">' +
      '<span class="theme-slider-track" data-slider-owner="old"></span>' +
      '<span class="theme-slider-thumb-visual" data-slider-owner="old"></span>' +
      '<span class="theme-slider-track"></span><span data-slider-owner="other"></span></div>';
    mount();
    expect(document.querySelectorAll('[data-slider-owner="old"]')).toHaveLength(0);
    expect(document.querySelectorAll('.theme-slider-thumb-visual')).toHaveLength(1);
    disposables.clear();
    expect(document.querySelectorAll('.theme-slider-track')).toHaveLength(1);
    expect(document.querySelector('[data-slider-owner="other"]')).not.toBeNull();
    expect(document.querySelector('input')!.dataset.sliderOwner).toBe('host');
  });

  it('两段轨道是真实元素，随装饰层一起挂载和摘除', () => {
    document.body.innerHTML = '<input class="b3-slider" type="range" min="0" max="100" value="0">';
    mount();
    expect(document.querySelectorAll('.theme-slider-track--active')).toHaveLength(1);
    expect(document.querySelectorAll('.theme-slider-track--inactive')).toHaveLength(1);

    disposables.clear();
    expect(document.querySelectorAll('.theme-slider-track')).toHaveLength(0);
  });

  it('先装饰后接管原生轨道，移动到新父级和移除时还原布局与标记', async () => {
    document.body.innerHTML =
      '<div style="position:static; --slider-ratio:0.8"><input class="b3-slider" type="range"></div><section></section>';
    const input = document.querySelector('input')!;
    const first = input.parentElement!;
    const second = document.querySelector('section')!;
    const records = new MutationObserver(() => {});
    records.observe(first, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    mount();
    const changes = records.takeRecords();
    records.disconnect();
    expect(changes[0].type).toBe('childList');
    expect(changes.at(-1)?.target).toBe(input);
    expect(first.style.position).toBe('relative');
    second.append(input);
    await afterMacrotask();
    expect(first.style.position).toBe('static');
    expect(first.style.getPropertyValue('--slider-ratio')).toBe('0.8');
    expect(first.children).toHaveLength(0);
    expect(second.querySelectorAll('.theme-slider-track')).toHaveLength(2);
    input.remove();
    await afterMacrotask();
    expect(second.children).toHaveLength(0);
    expect(input.hasAttribute('data-slider-owner')).toBe(false);
    expect(input.classList.contains('theme-slider--enhanced')).toBe(false);
  });

  it('明暗切换时未广播变量变化也能刷新手柄颜色', async () => {
    document.body.innerHTML = '<div><input type="range" class="b3-slider" style="color:rgb(1, 2, 3)"></div>';
    const input = document.querySelector('input')!;
    mount();
    input.style.color = 'rgb(4, 5, 6)';
    document.documentElement.setAttribute('data-theme-mode', 'dark');
    await afterMacrotask();
    expect(input.parentElement!.style.getPropertyValue('--slider-color')).toBe('rgb(4, 5, 6)');
  });

  it('input 换值与变量广播不重读布局几何，避免换色后强制整页重排', async () => {
    document.body.innerHTML = '<div><input class="b3-slider" type="range" min="0" max="100" value="10"></div>';
    mount();
    const input = document.querySelector<HTMLInputElement>('.b3-slider')!;
    const host = input.parentElement!;
    const cwSpy = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get');
    const offLeftSpy = vi.spyOn(HTMLElement.prototype, 'offsetLeft', 'get');
    try {
      cwSpy.mockClear();
      offLeftSpy.mockClear();
      input.value = '75';
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      document.dispatchEvent(new CustomEvent(VARS_CHANGED_EVENT));
      await afterMacrotask();

      expect(host.style.getPropertyValue('--slider-ratio')).toBe('0.7500');
      expect(cwSpy).not.toHaveBeenCalled();
      expect(offLeftSpy).not.toHaveBeenCalled();
    } finally {
      cwSpy.mockRestore();
      offLeftSpy.mockRestore();
    }
  });
});
