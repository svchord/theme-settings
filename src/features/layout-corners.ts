import { watchMutations } from '../dom-mutation';
import { toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';

const ATTR = 'data-theme-corners';
const CENTER = '#layouts .layout__center';
const CONTAINER = '.layout-tab-container';

/**
 * 内容页四角归属。
 *
 * 分屏会把 .layout__center 拆成任意层级的 Layout/Wnd（左右分屏比上下分屏多一层包裹），
 * 用 :first-child / :last-child 推角在两种方向上会互相串位：上下分屏时首行拿不到
 * 右上角、末行却多出一个右上角。这里只看几何——容器的那条边和 center 的边重合，
 * 就说明它贴着内容区那一侧，再把两个方向交起来得到角。
 *
 * 只打标不改样式：圆角值、是否生效由主题 CSS 决定（顶栏融合、side-merge 各有条件）。
 */
function update(center: HTMLElement, containers: HTMLElement[]): void {
  const cr = center.getBoundingClientRect();
  if (cr.width < 2 || cr.height < 2) return;
  for (const el of containers) {
    const r = el.getBoundingClientRect();
    const pane = el.parentElement;
    if (!pane || r.width < 2 || r.height < 2) {
      el.removeAttribute(ATTR);
      continue;
    }
    const atTop = Math.abs(pane.getBoundingClientRect().top - cr.top) < 1;
    const atBottom = Math.abs(r.bottom - cr.bottom) < 1;
    const atLeft = Math.abs(r.left - cr.left) < 1;
    const atRight = Math.abs(r.right - cr.right) < 1;
    const corners: string[] = [];
    if (atTop && atLeft) corners.push('tl');
    if (atTop && atRight) corners.push('tr');
    if (atBottom && atLeft) corners.push('bl');
    if (atBottom && atRight) corners.push('br');
    const value = corners.join(' ');
    if (!value) el.removeAttribute(ATTR);
    else if (value !== el.getAttribute(ATTR)) el.setAttribute(ATTR, value);
  }
}

export const layoutCornersFeature: ThemeFeature = {
  id: 'layout-corners',
  mount({ root, disposables }) {
    let frame = 0;
    let dirty = true;
    const panes = new Map<HTMLElement, HTMLElement[]>();
    let observed = new Set<Element>();
    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    const layout = watchMutations({
      attributes: true,
      attributeFilter: ['class', 'style'],
      onRecords(records) {
        if (records.some((record) => record.attributeName === 'class')) dirty = true;
        schedule();
      },
    });

    // 分屏交换位置时尺寸可能不变。只监听布局路径，编辑器内容和其他窗口的变化不影响四角。
    function scan(): void {
      dirty = false;
      panes.clear();
      layout.disconnect();
      const next = new Set<Element>();
      for (const center of root.querySelectorAll<HTMLElement>(CENTER)) {
        const containers = Array.from(center.querySelectorAll<HTMLElement>(CONTAINER));
        panes.set(center, containers);
        next.add(center);
        for (const container of containers) {
          for (let el: HTMLElement | null = container; el && !next.has(el); el = el.parentElement) next.add(el);
        }
      }
      for (const el of observed) {
        if (next.has(el)) continue;
        el.removeAttribute(ATTR);
        resize?.unobserve(el);
      }
      for (const el of next) {
        if (!observed.has(el)) resize?.observe(el);
        layout.observe(el);
      }
      observed = next;
    }

    function apply(): void {
      frame = 0;
      if (dirty) scan();
      for (const [center, containers] of panes) update(center, containers);
    }

    function schedule(): void {
      if (!frame) frame = requestAnimationFrame(apply);
    }

    // 宿主会替换整个中心区，也可能先挂空分屏再填入内容。
    const containsLayout = (node: Node) =>
      node instanceof Element &&
      (observed.has(node) ||
        node.matches('.layout__center, .layout-tab-container') ||
        node.querySelector('.layout__center, .layout-tab-container'));
    const structure = watchMutations({
      childList: true,
      subtree: true,
      onRecords(records) {
        if (dirty) return;
        for (const record of records) {
          if (!(record.target instanceof Element) || record.target.closest(CONTAINER)) continue;
          if (
            observed.has(record.target) ||
            Array.from(record.addedNodes).some(containsLayout) ||
            Array.from(record.removedNodes).some(containsLayout)
          ) {
            dirty = true;
            schedule();
            return;
          }
        }
      },
    });
    structure.observe(root);
    window.addEventListener('resize', schedule);
    apply();

    disposables.add(
      toDisposable(() => {
        structure.dispose();
        layout.dispose();
        resize?.disconnect();
        window.removeEventListener('resize', schedule);
        if (frame) cancelAnimationFrame(frame);
        for (const el of observed) el.removeAttribute(ATTR);
      })
    );
  },
};
