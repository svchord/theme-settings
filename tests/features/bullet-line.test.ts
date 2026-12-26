import { findItem } from '@/config/items';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bulletLineFeature } from '@/features/bullet-line';
import { mergeConfigs } from '@/config/merge';
import { parseThemeConfig } from '@/config/parse';
import { DisposableStore } from '@/lifecycle';

const root = document.documentElement;
let disposables = new DisposableStore();

afterEach(() => {
  disposables.dispose();
  disposables = new DisposableStore();
  document.getSelection()?.removeAllRanges();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

function mount() {
  bulletLineFeature.mount({ root, options: {}, disposables });
}

async function nextFrame() {
  await Promise.resolve();
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function mockRect(el: Element, box: Box) {
  vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() => new DOMRect(box.x, box.y, box.w, box.h));
}

function makeItem(id: string, actionBox: Box): { li: HTMLElement; action: HTMLElement; text: Text } {
  const li = document.createElement('div');
  li.className = 'li';
  li.dataset.type = 'NodeListItem';
  li.dataset.nodeId = id;
  li.innerHTML = `<div class="protyle-action"><svg><use href="#iconDot"></use></svg></div><div class="p" data-type="NodeParagraph" data-node-id="${id}p"><div contenteditable="true">${id}</div></div>`;
  const action = li.querySelector<HTMLElement>('.protyle-action')!;
  const text = li.querySelector('.p [contenteditable]')!.firstChild as Text;
  mockRect(action, actionBox);
  mockRect(action.querySelector('svg')!, actionBox);
  mockRect(li, { x: actionBox.x - 10, y: actionBox.y, w: 400, h: 40 });
  return { li, action, text };
}

/** 按 border-box 内侧描边几何还原线段两端描边中心点（线宽 2px，scaleX(-1) 镜像左右）。 */
function strokeEndpoints(li: HTMLElement, originLeft: number, originTop: number) {
  const l = parseFloat(li.style.getPropertyValue('--ts-bl-left'));
  const t = parseFloat(li.style.getPropertyValue('--ts-bl-top'));
  const w = parseFloat(li.style.getPropertyValue('--ts-bl-width'));
  const h = parseFloat(li.style.getPropertyValue('--ts-bl-height'));
  const flipped = li.style.getPropertyValue('--ts-bl-sx') === '-1';
  const verticalCenterX = flipped ? l + w - 1 : l + 1;
  return {
    startX: originLeft + verticalCenterX,
    startY: originTop + t,
    endX: originLeft + (flipped ? l : l + w),
    endY: originTop + t + h - 1,
  };
}

function buildNestedList() {
  const editor = document.createElement('div');
  editor.className = 'protyle';
  const wysiwyg = document.createElement('div');
  wysiwyg.className = 'protyle-wysiwyg';
  editor.append(wysiwyg);
  document.body.append(editor);

  const outerList = document.createElement('div');
  outerList.className = 'list';
  outerList.dataset.type = 'NodeList';
  wysiwyg.append(outerList);

  const l1 = makeItem('l1', { x: 110, y: 50, w: 34, h: 30 });
  const midList = document.createElement('div');
  midList.className = 'list';
  midList.dataset.type = 'NodeList';
  const l2 = makeItem('l2', { x: 144, y: 100, w: 34, h: 30 });
  const innerList = document.createElement('div');
  innerList.className = 'list';
  innerList.dataset.type = 'NodeList';
  const l3 = makeItem('l3', { x: 178, y: 150, w: 34, h: 30 });

  l1.li.append(midList);
  midList.append(l2.li);
  l2.li.append(innerList);
  innerList.append(l3.li);
  outerList.append(l1.li);

  return { editor, wysiwyg, l1, l2, l3 };
}

function placeCaret(node: Node, offset = 0) {
  const selection = document.getSelection()!;
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  selection.removeAllRanges();
  selection.addRange(range);
}

function hasAnyMark(el: HTMLElement): boolean {
  return (
    el.hasAttribute('data-ts-bullet-active') ||
    el.hasAttribute('data-ts-bullet-segment') ||
    Array.from(el.style).some((name) => name.startsWith('--ts-bl-'))
  );
}

describe('bullet-line feature', () => {
  it('光标不动时，父项纯文本重排也会更新子弹线几何', async () => {
    const { l1, l2 } = buildNestedList();
    placeCaret(l2.text);
    mount();
    await nextFrame();
    const before = parseFloat(l1.li.style.getPropertyValue('--ts-bl-height'));
    mockRect(l2.action.querySelector('svg')!, { x: 144, y: 138, w: 34, h: 30 });
    l1.text.appendData('longer text');
    await nextFrame();
    expect(document.getSelection()?.anchorNode).toBe(l2.text);
    expect(parseFloat(l1.li.style.getPropertyValue('--ts-bl-height'))).toBe(before + 38);
  });

  it('内置开关默认关闭并驱动 bullet-line 挂载条件，主题不能占用内置项 id', () => {
    const merged = mergeConfigs({ tabs: [], texts: {} });
    const item = merged.tabs[0].groups.flatMap((group) => group.items).find((i) => i.id === 'bulletLine');
    expect(item).toMatchObject({ type: 'switch', default: false });
    expect(merged.features).toContainEqual({ id: 'bullet-line', when: { bulletLine: true } });

    const color = findItem(merged, 'bulletLineColor')!;
    expect(color).toMatchObject({
      type: 'color',
      default: 'theme',
      showWhen: { bulletLine: true },
      apply: { kind: 'variable', name: '--ts-bullet-line-color' },
    });
    const scss = readFileSync(resolve(process.cwd(), 'src/features/bullet-line.scss'), 'utf8');
    expect(scss).toContain('var(--ts-bullet-line-color, var(--b3-theme-primary))');

    const parsed = parseThemeConfig({
      tabs: [
        {
          id: 'mine',
          title: 'Mine',
          groups: [
            {
              items: [
                { id: 'bulletLine', type: 'switch', title: 'x', default: true },
                {
                  id: 'bulletLineColor',
                  type: 'color',
                  title: 'x',
                  default: 'theme',
                  apply: { kind: 'variable', name: '--x' },
                },
              ],
            },
          ],
        },
      ],
    });
    expect(parsed.config).toBeNull();
    expect(parsed.warnings.filter((w) => w.includes('内置保留配置项'))).toHaveLength(2);
  });

  it('选中嵌套列表时高亮祖先链并让描边中心精确对齐圆点中心，卸载完整还原', () => {
    const { l1, l2, l3 } = buildNestedList();
    placeCaret(l3.text, 1);
    mount();

    expect(root.getAttribute('data-ts-bullet-line')).toBe('on');
    expect(document.getElementById('theme-settings-bullet-line')).not.toBeNull();
    for (const item of [l1, l2, l3]) expect(item.li.getAttribute('data-ts-bullet-active')).toBe('');

    // 父圆点 (127, 65)，子圆点 (161, 115)，父 li 原点 (100, 50)。
    expect(l1.li.getAttribute('data-ts-bullet-segment')).toBe('');
    expect(l1.li.style.getPropertyValue('--ts-bl-left')).toBe('26px');
    expect(l1.li.style.getPropertyValue('--ts-bl-top')).toBe('15px');
    expect(l1.li.style.getPropertyValue('--ts-bl-width')).toBe('35px');
    expect(l1.li.style.getPropertyValue('--ts-bl-height')).toBe('51px');
    expect(l1.li.style.getPropertyValue('--ts-bl-sx')).toBe('1');
    expect(strokeEndpoints(l1.li, 100, 50)).toEqual({ startX: 127, startY: 65, endX: 161, endY: 115 });

    // 第二段：父圆点 l2 中心 (161, 115)，子圆点 l3 中心 (195, 165)，l2 li 原点 (134, 100)。
    expect(strokeEndpoints(l2.li, 134, 100)).toEqual({ startX: 161, startY: 115, endX: 195, endY: 165 });

    // 最内层子项没有子链，不画段。
    expect(l3.li.hasAttribute('data-ts-bullet-segment')).toBe(false);
    expect(l3.li.style.length).toBe(0);

    disposables.dispose();
    expect(root.hasAttribute('data-ts-bullet-line')).toBe(false);
    expect(document.getElementById('theme-settings-bullet-line')).toBeNull();
    for (const item of [l1, l2, l3]) expect(hasAnyMark(item.li)).toBe(false);
  });

  it('考虑父项边框偏移（clientLeft/clientTop）且坐标保持非负，RTL 负 dx 用 scaleX(-1) 镜像', () => {
    const { l1, l2 } = buildNestedList();
    Object.defineProperty(l1.li, 'clientLeft', { value: 4, configurable: true });
    Object.defineProperty(l1.li, 'clientTop', { value: 3, configurable: true });
    // 子圆点 X 在父圆点左边（RTL）：父 action 中心 (237, 75)，子 action 中心 (203, 105)，dx = -34。
    mockRect(l1.action, { x: 220, y: 60, w: 34, h: 30 });
    mockRect(l1.li.querySelector('svg')!, { x: 220, y: 60, w: 34, h: 30 });
    mockRect(l2.action, { x: 186, y: 90, w: 34, h: 30 });
    mockRect(l2.li.querySelector('svg')!, { x: 186, y: 90, w: 34, h: 30 });
    placeCaret(l2.text);
    mount();

    expect(l1.li.style.getPropertyValue('--ts-bl-left')).toBe('99px');
    expect(l1.li.style.getPropertyValue('--ts-bl-top')).toBe('22px');
    expect(l1.li.style.getPropertyValue('--ts-bl-width')).toBe('35px');
    expect(l1.li.style.getPropertyValue('--ts-bl-height')).toBe('31px');
    expect(l1.li.style.getPropertyValue('--ts-bl-sx')).toBe('-1');
    expect(strokeEndpoints(l1.li, 104, 53)).toEqual({ startX: 237, startY: 75, endX: 203, endY: 105 });
  });

  it('圆点图标位置偏离 action 盒中心时以 svg 实际中心为准', () => {
    const { l1, l2 } = buildNestedList();
    // 主题把 svg 在 action 内右移并下移 4px
    mockRect(l1.li.querySelector('svg')!, { x: 118, y: 56, w: 34, h: 30 });
    mockRect(l2.li.querySelector('svg')!, { x: 152, y: 106, w: 34, h: 30 });
    placeCaret(l2.text);
    mount();

    // svg 中心变为 (135, 71) 与 (169, 121)，l1 li 原点 (100, 50)，两端描边中心仍精确等于 svg 中心。
    expect(strokeEndpoints(l1.li, 100, 50)).toEqual({ startX: 135, startY: 71, endX: 169, endY: 121 });
  });

  it('光标移出列表、父级嵌入块或圆点隐藏时不串线并及时清理', () => {
    const { wysiwyg, l1, l2, l3 } = buildNestedList();
    // 嵌入块内部另有一套编辑器，光标在里面时不能连到外层的 l1 上。
    const embed = document.createElement('div');
    embed.className = 'render-node';
    const innerWy = document.createElement('div');
    innerWy.className = 'protyle-wysiwyg';
    const innerItem = makeItem('embed-li', { x: 300, y: 300, w: 34, h: 30 });
    embed.append(innerWy);
    innerWy.append(innerItem.li);
    l1.li.append(embed);
    placeCaret(innerItem.text);
    mount();

    expect(innerItem.li.getAttribute('data-ts-bullet-active')).toBe('');
    expect(l1.li.hasAttribute('data-ts-bullet-active')).toBe(false);
    expect(l1.li.hasAttribute('data-ts-bullet-segment')).toBe(false);
    expect(innerItem.li.hasAttribute('data-ts-bullet-segment')).toBe(false);

    // 光标回到外层嵌套列表，再折叠隐藏 l3 的 action。
    placeCaret(l3.text);
    document.dispatchEvent(new Event('selectionchange'));
    return nextFrame()
      .then(() => {
        expect(l3.li.getAttribute('data-ts-bullet-active')).toBe('');
        expect(l2.li.getAttribute('data-ts-bullet-segment')).toBe('');

        mockRect(l3.action, { x: 0, y: 0, w: 0, h: 0 });
        mockRect(l3.li.querySelector('svg')!, { x: 0, y: 0, w: 0, h: 0 });
        document.dispatchEvent(new Event('selectionchange'));
        return nextFrame();
      })
      .then(() => {
        expect(l3.li.hasAttribute('data-ts-bullet-active')).toBe(false);
        expect(l2.li.hasAttribute('data-ts-bullet-segment')).toBe(false);
        expect(l1.li.getAttribute('data-ts-bullet-segment')).toBe('');

        placeCaret(document.body);
        document.dispatchEvent(new Event('selectionchange'));
        return nextFrame().then(() => {
          expect(hasAnyMark(l1.li) || hasAnyMark(l2.li) || hasAnyMark(l3.li)).toBe(false);
          expect(wysiwyg.querySelectorAll('[data-ts-bullet-active]')).toHaveLength(0);
        });
      });
  });

  it('引用块等非列表容器里嵌套的 .li 仍沿最近祖先 .li 连线', () => {
    const { l2, l3 } = buildNestedList();
    // 把 l3 从 list 移到 l2 下的引用块里，仍是 l2 的后代 .li 祖先链。
    const bq = document.createElement('div');
    bq.className = 'bq';
    bq.dataset.type = 'NodeBlockquote';
    bq.append(l3.li.parentElement!);
    l2.li.append(bq);
    placeCaret(l3.text);
    mount();

    expect(l3.li.getAttribute('data-ts-bullet-active')).toBe('');
    expect(l2.li.getAttribute('data-ts-bullet-segment')).toBe('');
    expect(l2.li.style.getPropertyValue('--ts-bl-height')).toBe('51px');
  });

  it('selectionchange 合并到单帧；自身 class/style 写入不触发循环；几何不变不重写样式', async () => {
    const { l1, l3 } = buildNestedList();
    placeCaret(l3.text, 0);
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame');
    mount();
    expect(rafSpy).not.toHaveBeenCalled(); // 首次同步 render
    rafSpy.mockClear();

    for (let i = 0; i < 5; i++) document.dispatchEvent(new Event('selectionchange'));
    expect(rafSpy).toHaveBeenCalledTimes(1);
    await nextFrame();

    // MutationObserver 在微任务里投递：只 flush 微任务，既验证自身写入不回流，也不与 jsdom 原生 selectionchange 任务竞争。
    rafSpy.mockClear();
    await Promise.resolve();
    await Promise.resolve();
    expect(rafSpy).not.toHaveBeenCalled();

    const setProperty = vi.spyOn(l1.li.style, 'setProperty');
    placeCaret(l3.text, 1);
    document.dispatchEvent(new Event('selectionchange'));
    await nextFrame();
    expect(setProperty).not.toHaveBeenCalled();
  });

  it('fold 属性变化经 MutationObserver 触发重算，无需手动移动光标', async () => {
    const { l2, l3 } = buildNestedList();
    placeCaret(l3.text);
    mount();
    expect(l3.li.getAttribute('data-ts-bullet-active')).toBe('');

    mockRect(l3.action, { x: 0, y: 0, w: 0, h: 0 });
    mockRect(l3.li.querySelector('svg')!, { x: 0, y: 0, w: 0, h: 0 });
    l2.li.setAttribute('fold', '1');
    await nextFrame();
    await nextFrame();
    expect(l3.li.hasAttribute('data-ts-bullet-active')).toBe(false);
    expect(l2.li.hasAttribute('data-ts-bullet-segment')).toBe(false);
  });
});
