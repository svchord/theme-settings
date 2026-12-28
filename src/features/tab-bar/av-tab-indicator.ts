import { motionTiming, spatialTrack } from '../motion';
import { insertStyle, toDisposable } from '../../lifecycle';
import { addDisposableListener } from '../../dom';
import { watchMutations } from '../../dom-mutation';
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

function metrics(bar: HTMLElement) {
  const style = getComputedStyle(bar);
  const read = (key: string) => style.getPropertyValue('--ts-tab-indicator-' + key).trim();
  const px = (key: string, fallback: number) => {
    const value = read(key);
    return /^\d*\.?\d+px$/.test(value) ? Number.parseFloat(value) : fallback;
  };
  return {
    ...motionTiming(style, 'default-spatial', '--ts-tab-indicator'),
    height: px('height', 3),
    inset: px('inset', 16),
    minWidth: px('min-width', 24),
  };
}

export const avTabIndicatorFeature: ThemeFeature = {
  id: 'av-tab-indicator',
  mount({ disposables }) {
    disposables.add(insertStyle(STYLE_ID, CSS));
    const running = new Map<
      Element,
      { el: HTMLElement; velocity: () => { left?: number; width?: number }; finish: () => void }
    >();
    const start = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const item = event.target.closest<HTMLElement>(ITEM);
      if (!item || item.classList.contains('item--focus')) return;
      const bar = item.closest<HTMLElement>(BAR);
      const current = bar?.querySelector<HTMLElement>('.item--focus');
      if (!bar || !current) return;

      // 视图切换会替换整个头部，用外层数据库区分同页的多个指示条。
      const owner =
        bar.closest('[data-type="NodeAttributeView"]') ??
        bar.closest('.av') ??
        bar.closest('.av__header')?.parentElement ??
        bar.parentElement?.parentElement ??
        bar;
      for (const [block, entry] of running) if (!block.isConnected) entry.finish();
      const previous = running.get(owner);
      // cancel 后浮层会失去当前的 left 和 width，不能从选中项的终点重新起步。
      const frame = previous?.el.getBoundingClientRect();
      const speed = previous?.velocity();
      previous?.finish();
      const { duration, easing, height, inset, minWidth } = metrics(bar);
      if (!duration || !height) return;
      const box = (tab: HTMLElement) => {
        const rect = tab.getBoundingClientRect();
        return { left: rect.left + inset, width: Math.max(minWidth, rect.width - inset * 2) };
      };
      // ::after 对齐 padding box，1px 分隔线在它下方。像素取整避免细线模糊。
      const top = Math.round(bar.getBoundingClientRect().bottom - 1 - height);
      const el = document.createElement('span');
      el.className = 'theme-av-indicator';
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText = `position:fixed;top:${top}px;height:${height}px;border-radius:${height}px;background:var(--b3-theme-primary);pointer-events:none;z-index:10`;
      const from = frame ?? box(current);
      const to = box(item);
      // 变向时位置和宽度的速度不同，只有此时需要分开补间。
      const left = spatialTrack({ duration, easing }, from.left, to.left, speed?.left);
      const width = spatialTrack({ duration, easing }, from.width, to.width, speed?.width);
      const split = left.easing !== width.easing;
      const frames = [from, to].map((rect) =>
        split ? { left: rect.left + 'px' } : { left: rect.left + 'px', width: rect.width + 'px' }
      );
      document.body.append(el);
      const anim = el.animate(frames, { duration, easing: left.easing, fill: 'both' });
      const resize = split
        ? el.animate({ width: [from.width + 'px', to.width + 'px'] }, { duration, easing: width.easing, fill: 'both' })
        : undefined;
      const velocity = () => ({ left: left.sample(anim)?.velocity, width: width.sample(resize ?? anim)?.velocity });

      let hidden = bar;
      hidden.setAttribute(HIDE_ATTR, '');
      const observer = watchMutations({
        childList: true,
        subtree: true,
        onRecords(records) {
          if (hidden.isConnected) return;
          for (const record of records) {
            for (const node of record.addedNodes) {
              if (!(node instanceof HTMLElement) || !node.isConnected) continue;
              const next = node.matches(BAR) ? node : node.querySelector<HTMLElement>(BAR);
              if (!next) continue;
              hidden.removeAttribute(HIDE_ATTR);
              hidden = next;
              hidden.setAttribute(HIDE_ATTR, '');
              return;
            }
          }
        },
      });
      observer.observe(owner);

      const finish = () => {
        if (running.get(owner)?.el !== el) return;
        running.delete(owner);
        observer.dispose();
        window.clearTimeout(timer);
        anim.onfinish = anim.oncancel = null;
        anim.cancel();
        resize?.cancel();
        el.remove();
        hidden.removeAttribute(HIDE_ATTR);
      };
      running.set(owner, { el, velocity, finish });
      anim.onfinish = anim.oncancel = finish;
      const timer = window.setTimeout(finish, duration + 350);
    };

    disposables.add(addDisposableListener(document, 'click', start, true));
    disposables.add(
      toDisposable(() => {
        for (const { finish } of running.values()) finish();
      })
    );
  },
};
