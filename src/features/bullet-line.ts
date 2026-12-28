import { addDisposableListener } from '../dom';
import { watchMutations } from '../dom-mutation';
import { insertStyle, toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';
import bulletLineCss from './bullet-line.scss?inline';

const ROOT_ATTRIBUTE = 'data-ts-bullet-line';
const ACTIVE_ATTRIBUTE = 'data-ts-bullet-active';
const SEGMENT_ATTRIBUTE = 'data-ts-bullet-segment';
const SEGMENT_PROPS = ['--ts-bl-left', '--ts-bl-top', '--ts-bl-width', '--ts-bl-height', '--ts-bl-sx'] as const;
const STROKE_WIDTH = 2;
const HALF_STROKE = STROKE_WIDTH / 2;

interface Point {
  x: number;
  y: number;
}

interface Segment {
  left: string;
  top: string;
  width: string;
  height: string;
  sx: string;
}

function px(value: number): string {
  return `${Math.round(value * 100) / 100}px`;
}

/** u/t 圆点优先取 svg 盒中心（主题挪 svg 位置也能跟上），o 数字文本无 svg 时取 action 盒中心。 */
function measureBullet(item: HTMLElement): Point | null {
  const action = item.querySelector<HTMLElement>(':scope > .protyle-action');
  if (!action) return null;
  const svg = action.querySelector('svg')?.getBoundingClientRect();
  const rect = svg && (svg.width || svg.height) ? svg : action.getBoundingClientRect();
  if (!rect.width && !rect.height) return null;
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

/** 从光标向上收集祖先列表项（内 → 外）；遇编辑区根或嵌入块容器即停，避免跨嵌入文档串线。 */
function collectChain(): HTMLElement[] {
  const selection = document.getSelection();
  if (!selection || selection.rangeCount === 0) return [];
  const start = selection.getRangeAt(0).startContainer;
  const chain: HTMLElement[] = [];
  let node: Element | null = start instanceof Element ? start : start.parentElement;
  for (; node; node = node.parentElement) {
    if (node instanceof HTMLElement && node.dataset.type === 'NodeListItem') chain.push(node);
    if (node.classList.contains('protyle-wysiwyg') || node.classList.contains('render-node')) break;
  }
  return chain;
}

export const bulletLineFeature: ThemeFeature = {
  id: 'bullet-line',
  mount({ root, disposables }) {
    root.setAttribute(ROOT_ATTRIBUTE, 'on');
    disposables.add(toDisposable(() => root.removeAttribute(ROOT_ATTRIBUTE)));
    disposables.add(insertStyle('theme-settings-bullet-line', bulletLineCss));

    const active = new Set<HTMLElement>();
    const segments = new Map<HTMLElement, Segment>();
    let observedEditor: Element | null = null;
    let frame = 0;

    function clearSegment(el: HTMLElement): void {
      el.removeAttribute(SEGMENT_ATTRIBUTE);
      for (const prop of SEGMENT_PROPS) el.style.removeProperty(prop);
    }

    function render(): void {
      frame = 0;
      const chain = collectChain();
      const centers = new Map<HTMLElement, Point | null>();
      const centerOf = (item: HTMLElement): Point | null => {
        if (!centers.has(item)) centers.set(item, measureBullet(item));
        return centers.get(item) ?? null;
      };

      const nextActive = new Set<HTMLElement>();
      for (const item of chain) {
        if (centerOf(item)) nextActive.add(item);
      }

      const nextSegments = new Map<HTMLElement, Segment>();
      for (let i = 0; i < chain.length - 1; i++) {
        const child = chain[i];
        const parent = chain[i + 1];
        const p = centerOf(parent);
        const c = centerOf(child);
        if (!p || !c) continue;
        const dx = c.x - p.x;
        const dy = c.y - p.y;
        if (dy <= 0) continue;
        // border 画在 border-box 内侧：竖线中心在 left + 半线宽，横线中心在 top + height - 半线宽，
        // 所以补半个线宽让描边中心线（而不是边框外沿）对齐圆点中心；dx < 0（RTL）用 scaleX(-1) 镜像左竖边。
        const rect = parent.getBoundingClientRect();
        const x0 = p.x - (rect.left + parent.clientLeft);
        const y0 = p.y - (rect.top + parent.clientTop);
        nextSegments.set(parent, {
          left: px(dx >= 0 ? x0 - HALF_STROKE : x0 + dx),
          top: px(y0),
          width: px(Math.abs(dx) + HALF_STROKE),
          height: px(dy + HALF_STROKE),
          sx: dx < 0 ? '-1' : '1',
        });
      }

      for (const el of [...active]) {
        if (nextActive.has(el)) continue;
        el.removeAttribute(ACTIVE_ATTRIBUTE);
        active.delete(el);
      }
      for (const el of nextActive) {
        if (active.has(el)) continue;
        el.setAttribute(ACTIVE_ATTRIBUTE, '');
        active.add(el);
      }

      for (const [el] of [...segments]) {
        if (nextSegments.has(el)) continue;
        clearSegment(el);
        segments.delete(el);
      }
      for (const [el, seg] of nextSegments) {
        const prev = segments.get(el);
        if (
          prev &&
          prev.left === seg.left &&
          prev.top === seg.top &&
          prev.width === seg.width &&
          prev.height === seg.height &&
          prev.sx === seg.sx
        ) {
          continue;
        }
        if (!prev) el.setAttribute(SEGMENT_ATTRIBUTE, '');
        el.style.setProperty('--ts-bl-left', seg.left);
        el.style.setProperty('--ts-bl-top', seg.top);
        el.style.setProperty('--ts-bl-width', seg.width);
        el.style.setProperty('--ts-bl-height', seg.height);
        el.style.setProperty('--ts-bl-sx', seg.sx);
        segments.set(el, seg);
      }

      // 只盯外层固定尺寸的 .protyle，不盯随打字增高的 wysiwyg，避免自身绘制触发 ResizeObserver 循环。
      const editor = chain.length ? chain[chain.length - 1].closest('.protyle') : null;
      if (editor !== observedEditor) {
        resize?.disconnect();
        observedEditor = editor;
        if (editor) resize?.observe(editor);
      }
    }

    function schedule(): void {
      if (!frame) frame = requestAnimationFrame(render);
    }

    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    // 光标不动时，祖先项的文本变化也可能推移子项。排除自身写入的标记和样式。
    const mutations = watchMutations({
      childList: true,
      characterData: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['fold', 'data-subtype'],
      onRecords(records) {
        if (
          observedEditor &&
          (!observedEditor.isConnected || records.some(({ target }) => observedEditor?.contains(target)))
        )
          schedule();
      },
    });
    if (document.body) mutations.observe(document.body);

    disposables.add(addDisposableListener(document, 'selectionchange', schedule));
    disposables.add(addDisposableListener(window, 'resize', schedule));
    disposables.add(
      toDisposable(() => {
        mutations.dispose();
        resize?.disconnect();
        if (frame) cancelAnimationFrame(frame);
        for (const el of active) el.removeAttribute(ACTIVE_ATTRIBUTE);
        active.clear();
        for (const el of segments.keys()) clearSegment(el);
        segments.clear();
      })
    );

    render();
  },
};
