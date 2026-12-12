import { insertStyle, toDisposable } from '../../lifecycle';
import type { ThemeFeature } from '../types';

/**
 * 数据库视图切换条的指示条滑动。
 *
 * 宿主每次切视图都会把整个 av 头部重建（.av__header / .av__views / .layout-tab-bar
 * 全部换新），主题挂在 .layout-tab-bar::after 上的指示条跟着一起换——新伪元素没有
 * 「变化前」的样式，CSS transition 永远不触发。弹窗里的 tab 不重建，所以那边能滑。
 *
 * 这里补一段 WAAPI：点击当下就按目标页签的矩形起跑（不等宿主重排，否则先僵 40ms），
 * 新头部挂上来的那个微任务里把 CSS 那条藏掉，免得目标位置先闪一条；演完删浮层、放回 CSS。
 *
 * 曲线和主题那条 ::after 一致：M3 的 tab 指示条用 Compose PrimaryTabRow 的
 * MotionSchemeKeyTokens.DefaultSpatial 弹簧；Expressive 方案下是 ζ0.8 / k380，
 * 1.5% 过冲、0.1% 收敛约 450ms。
 */
const STYLE_ID = 'theme-av-tab-indicator';
/** 滑动期间藏掉 CSS 那条，别和浮层上的那条叠成两条。 */
const CSS = '.av__views > .layout-tab-bar[data-ts-av-indicator]::after{opacity:0}';

const BAR = '.av__views > .layout-tab-bar';
const ITEM = '.av__views > .layout-tab-bar .item';
const HIDE_ATTR = 'data-ts-av-indicator';
const HEIGHT = 3;
/** 和 CSS 里的 HorizontalTextPadding 一致：指示条只盖内容宽。 */
const INSET = 16;
const MIN_WIDTH = 24;
const DURATION = 450;
const EASING =
  'linear(0, 0.0214, 0.076, 0.1517, 0.2394, 0.3318, 0.4238, 0.5119, 0.5937, 0.6676, 0.7331, 0.79, 0.8386, 0.8793, 0.9128, 0.94, 0.9615, 0.9782, 0.9908, 1.0001, 1.0066, 1.011, 1.0136, 1.0149, 1.0152, 1.0148, 1.0139, 1.0127, 1.0114, 1.01, 1.0086, 1.0072, 1.006, 1.0049, 1.0039, 1.0031, 1.0024, 1.0018, 1.0013, 1.0009, 1)';
/** 宿主没换头部（点了没切）时别让浮层一直挂着。 */
const GIVE_UP = 800;

interface Box {
  left: number;
  width: number;
  top: number;
}

function indicatorBox(item: HTMLElement, bar: HTMLElement): Box {
  const itemRect = item.getBoundingClientRect();
  const barRect = bar.getBoundingClientRect();
  return {
    left: itemRect.left + INSET,
    width: Math.max(MIN_WIDTH, itemRect.width - INSET * 2),
    /* ::after 的 bottom:0 落在条的 padding box 底部，比 border-box 高 1px。
       取整：3px 的细条落在半像素上会被抗锯齿摊成 4 行，看着就是"变高、变糊"。 */
    top: Math.round(barRect.bottom - 1 - HEIGHT),
  };
}

export const avTabIndicatorFeature: ThemeFeature = {
  id: 'av-tab-indicator',
  mount({ disposables }) {
    disposables.add(insertStyle(STYLE_ID, CSS));

    let overlay: HTMLElement | null = null;
    let observer: MutationObserver | null = null;
    let timer = 0;

    const stop = (): void => {
      if (timer) {
        window.clearTimeout(timer);
        timer = 0;
      }
      observer?.disconnect();
      observer = null;
      overlay?.remove();
      overlay = null;
      for (const bar of document.querySelectorAll<HTMLElement>(`[${HIDE_ATTR}]`)) bar.removeAttribute(HIDE_ATTR);
    };

    const start = (event: MouseEvent): void => {
      if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const item = target.closest<HTMLElement>(ITEM);
      if (!item || item.classList.contains('item--focus')) return;
      const bar = item.closest<HTMLElement>(BAR);
      const current = bar?.querySelector<HTMLElement>('.item--focus');
      if (!bar || !current) return;

      stop();
      const from = indicatorBox(current, bar);
      /* 目标就是被点的那一条：它的矩形点击时已经知道，不用等宿主重排。 */
      const to = indicatorBox(item, bar);
      /* 旧条那条先藏掉：它要等宿主换完头部才消失，这段时间会和浮层叠成两条。 */
      bar.setAttribute(HIDE_ATTR, '');
      const el = document.createElement('span');
      el.className = 'theme-av-indicator';
      el.style.cssText = [
        'position: fixed',
        `left: ${from.left}px`,
        `top: ${from.top}px`,
        `width: ${from.width}px`,
        `height: ${HEIGHT}px`,
        /* Compose 的 ActiveIndicatorShape 是 RoundedCornerShape(3.dp)——四角都圆。 */
        'border-radius: 3px',
        'background: var(--b3-theme-primary)',
        'pointer-events: none',
        'z-index: 10',
      ].join('; ');
      document.body.append(el);
      overlay = el;

      let next: HTMLElement | null = null;
      const anim = el.animate(
        [
          { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px` },
          { left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px` },
        ],
        { duration: DURATION, easing: EASING, fill: 'forwards' }
      );
      anim.onfinish = () => {
        next?.removeAttribute(HIDE_ATTR);
        el.remove();
        overlay = null;
      };

      /* 宿主换的是整块头部：新的一条挂上来时（微任务，早于绘制）先把 CSS 那条藏掉。 */
      observer = new MutationObserver(() => {
        const found = document.querySelector<HTMLElement>(BAR);
        if (!found || found === bar || found === next) return;
        next = found;
        next.setAttribute(HIDE_ATTR, '');
        observer?.disconnect();
        observer = null;
      });
      observer.observe(document.body, { childList: true, subtree: true });
      timer = window.setTimeout(stop, GIVE_UP);
    };

    document.addEventListener('click', start, true);
    disposables.add(
      toDisposable(() => {
        document.removeEventListener('click', start, true);
        stop();
      })
    );
  },
};
