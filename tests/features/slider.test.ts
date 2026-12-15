import { beforeEach, describe, expect, it } from 'vitest';
import { VARS_CHANGED_EVENT } from '@/apply/applier';
import { sliderFeature } from '@/features/slider';
import { DisposableStore } from '@/lifecycle';

const live: DisposableStore[] = [];

function mount() {
  const disposables = new DisposableStore();
  live.push(disposables);
  sliderFeature.mount({
    root: document.documentElement,
    options: {},
    disposables,
  });
  return { disposables };
}

describe('sliderFeature', () => {
  /* 每个用例独立 DOM。上一个用例若在断言处提前退出，它的 observer 还活着，
   * 清空 DOM 会被当成节点移除并重新挂载，污染下一个用例的计数。 */
  beforeEach(() => {
    for (const disposables of live.splice(0)) disposables.dispose();
    document.body.innerHTML = '';
  });

  /* --slider-ratio 写在 input 的父级上：两段轨道和视觉 thumb 是 input 的
   * 兄弟元素，只能从父级继承，写在自己身上它们读不到。 */
  it('按原生 value 把 --slider-ratio 写到父级，并在 input 时更新', () => {
    /* 每个 input 独占一个父级：几何变量挂在父级上，共用一个父级会互相覆盖。 */
    document.body.innerHTML =
      '<div><input class="b3-slider" type="range" min="9" max="72" value="16"></div>' +
      '<div><input class="b3-slider" type="range" min="0" max="100" value="50"></div>';
    const { disposables } = mount();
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
    disposables.dispose();
    expect(firstHost.style.getPropertyValue('--slider-ratio')).toBe('');
    expect(first.classList.contains('theme-slider--enhanced')).toBe(false);
    expect(document.querySelectorAll('.theme-slider-thumb-visual')).toHaveLength(0);
  });

  /* 颜色镜像到父级的 --slider-color，主题再从那里取；thumb 自己不写内联颜色。 */
  it('任一滑块输入后，其余滑块的颜色也会重读', () => {
    document.body.innerHTML =
      '<div><input class="b3-slider" type="range" min="0" max="10" value="5" style="color: rgb(1, 2, 3)"></div>' +
      '<div><input class="b3-slider" type="range" min="0" max="10" value="5" style="color: rgb(1, 2, 3)"></div>';
    const { disposables } = mount();
    const [first, second] = document.querySelectorAll<HTMLInputElement>('.b3-slider');
    if (!first || !second) throw new Error('missing sliders');
    const secondHost = second.parentElement;

    // 面板在 input 之后才写调色板；第二个滑块的颜色要在下一拍被重读。
    second.style.color = 'rgb(9, 9, 9)';
    first.dispatchEvent(new Event('input', { bubbles: true }));
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        expect(secondHost?.style.getPropertyValue('--slider-color')).toBe('rgb(9, 9, 9)');
        disposables.dispose();
        resolve();
      }, 16);
    });
  });

  it('变量重写后重读计算颜色，--slider-color 跟随换色', () => {
    document.body.innerHTML =
      '<div class="config-range__desktop b3-tooltips" aria-label="5"><input class="b3-slider" type="range" min="0" max="10" value="5" style="color: rgb(1, 2, 3)"></div>';
    const { disposables } = mount();
    const input = document.querySelector<HTMLInputElement>('.b3-slider');
    if (!input) throw new Error('missing slider');
    const host = input.parentElement;
    if (!host) throw new Error('missing host');
    expect(host.style.getPropertyValue('--slider-color')).toBe('rgb(1, 2, 3)');

    // 换种子色只重写变量样式表，不改滑块属性；颜色必须靠广播事件重读。
    input.style.color = 'rgb(4, 5, 6)';
    document.dispatchEvent(new CustomEvent(VARS_CHANGED_EVENT));
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        expect(host.style.getPropertyValue('--slider-color')).toBe('rgb(4, 5, 6)');
        disposables.dispose();
        resolve();
      }, 16);
    });
  });

  it('新增的滑块会被补上装饰层', () => {
    document.body.innerHTML = '<input class="b3-slider" type="range" min="0" max="10" value="5">';
    const { disposables } = mount();
    const added = document.createElement('input');
    added.className = 'b3-slider';
    added.type = 'range';
    added.min = '0';
    added.max = '10';
    added.value = '5';
    document.body.append(added);
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        expect(added.classList.contains('theme-slider--enhanced')).toBe(true);
        expect(document.querySelectorAll('.theme-slider-thumb-visual')).toHaveLength(2);
        disposables.dispose();
        resolve();
      }, 16);
    });
  });

  /* 思源的 setCurrentIndex 只写 input.value，不派发事件、也不改 value 属性，
   * 随后紧跟 updateLabel() 把 "Blocks a/b" 写进滚动条容器的 aria-label。
   * 旧实现只监听 input/change，于是点上下按钮后文档滚到底了、手柄还停在原处。 */
  it('宿主的 aria-label 更新会带动 --slider-ratio 重算', () => {
    document.body.innerHTML =
      '<div class="protyle-scroll__bar" aria-label="Blocks 20/20"><input class="b3-slider" type="range" min="1" max="20" value="20"></div>';
    const { disposables } = mount();
    const input = document.querySelector<HTMLInputElement>('.b3-slider');
    const bar = document.querySelector<HTMLElement>('.protyle-scroll__bar');
    if (!input || !bar) throw new Error('missing slider');
    expect(bar.style.getPropertyValue('--slider-ratio')).toBe('1.0000');

    // 复刻 setCurrentIndex：先写 value，再写 aria-label，全程不派发事件。
    input.value = '1';
    bar.setAttribute('aria-label', 'Blocks 1/20');
    return new Promise<void>((resolve) => {
      setTimeout(() => {
        expect(bar.style.getPropertyValue('--slider-ratio')).toBe('0.0000');
        disposables.dispose();
        resolve();
      }, 16);
    });
  });

  it('两段轨道是真实元素，随装饰层一起挂载和摘除', () => {
    document.body.innerHTML = '<input class="b3-slider" type="range" min="0" max="100" value="0">';
    const { disposables } = mount();
    expect(document.querySelectorAll('.theme-slider-track--active')).toHaveLength(1);
    expect(document.querySelectorAll('.theme-slider-track--inactive')).toHaveLength(1);

    disposables.dispose();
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
    await new Promise((resolve) => setTimeout(resolve, 16));
    expect(first.style.position).toBe('static');
    expect(first.style.getPropertyValue('--slider-ratio')).toBe('0.8');
    expect(first.children).toHaveLength(0);
    expect(second.querySelectorAll('.theme-slider-track')).toHaveLength(2);
    input.remove();
    await new Promise((resolve) => setTimeout(resolve, 16));
    expect(second.children).toHaveLength(0);
    expect(input.hasAttribute('data-slider-owner')).toBe(false);
    expect(input.classList.contains('theme-slider--enhanced')).toBe(false);
  });

  it('明暗切换时未广播变量变化也能刷新手柄颜色', async () => {
    document.body.innerHTML = '<div><input type="range" class="b3-slider" style="color:rgb(1, 2, 3)"></div>';
    const input = document.querySelector('input')!;
    const { disposables } = mount();
    input.style.color = 'rgb(4, 5, 6)';
    document.documentElement.setAttribute('data-theme-mode', 'dark');
    try {
      await new Promise((resolve) => setTimeout(resolve, 16));
      expect(input.parentElement!.style.getPropertyValue('--slider-color')).toBe('rgb(4, 5, 6)');
    } finally {
      disposables.dispose();
      document.documentElement.removeAttribute('data-theme-mode');
    }
  });
});
