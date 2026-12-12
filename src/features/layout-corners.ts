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
function update(): void {
  for (const center of document.querySelectorAll<HTMLElement>(CENTER)) {
    const cr = center.getBoundingClientRect();
    if (cr.width < 2 || cr.height < 2) continue;
    for (const el of center.querySelectorAll<HTMLElement>(CONTAINER)) {
      const r = el.getBoundingClientRect();
      const pane = el.parentElement;
      if (!pane || r.width < 2 || r.height < 2) {
        el.removeAttribute(ATTR);
        continue;
      }
      const pr = pane.getBoundingClientRect();
      const atTop = Math.abs(pr.top - cr.top) < 1;
      const atBottom = Math.abs(r.bottom - cr.bottom) < 1;
      const atLeft = Math.abs(r.left - cr.left) < 1;
      const atRight = Math.abs(r.right - cr.right) < 1;
      const corners: string[] = [];
      if (atTop && atLeft) corners.push('tl');
      if (atTop && atRight) corners.push('tr');
      if (atBottom && atLeft) corners.push('bl');
      if (atBottom && atRight) corners.push('br');
      if (corners.length) el.setAttribute(ATTR, corners.join(' '));
      else el.removeAttribute(ATTR);
    }
  }
}

export const layoutCornersFeature: ThemeFeature = {
  id: 'layout-corners',
  title: { default: 'Layout corners', 'zh-CN': '内容区圆角' },
  mount({ root, disposables }) {
    const raf =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (cb: FrameRequestCallback) => window.setTimeout(cb, 0);
    const cancel =
      typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : (id: number) => window.clearTimeout(id);
    let frame = 0;
    const observer = new MutationObserver(schedule);
    const resizeObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
    const observed = new WeakSet<Element>();

    function observeCenters(): void {
      if (!resizeObserver) return;
      for (const center of root.querySelectorAll(CENTER)) {
        if (observed.has(center)) continue;
        observed.add(center);
        resizeObserver.observe(center);
      }
    }
    function apply(): void {
      observeCenters();
      update();
    }
    function schedule(): void {
      if (frame) return;
      frame = raf(() => {
        frame = 0;
        apply();
      });
    }

    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style'] });
    window.addEventListener('resize', schedule);
    apply();

    disposables.add(
      toDisposable(() => {
        observer.disconnect();
        resizeObserver?.disconnect();
        window.removeEventListener('resize', schedule);
        if (frame) cancel(frame);
        for (const el of root.querySelectorAll<HTMLElement>(`[${ATTR}]`)) el.removeAttribute(ATTR);
      })
    );
    // 布局在恢复后才稳定，下一帧再算一次。
    schedule();
  },
};
