import { parseDuration, reducedMotion } from '../motion';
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
const EASING =
  'linear(0, 0.0214, 0.076, 0.1517, 0.2394, 0.3318, 0.4238, 0.5119, 0.5937, 0.6676, 0.7331, 0.79, 0.8386, 0.8793, 0.9128, 0.94, 0.9615, 0.9782, 0.9908, 1.0001, 1.0066, 1.011, 1.0136, 1.0149, 1.0152, 1.0148, 1.0139, 1.0127, 1.0114, 1.01, 1.0086, 1.0072, 1.006, 1.0049, 1.0039, 1.0031, 1.0024, 1.0018, 1.0013, 1.0009, 1)';

function metrics(bar: HTMLElement) {
  const style = getComputedStyle(bar);
  const read = (key: string) => style.getPropertyValue('--ts-tab-indicator-' + key).trim();
  const px = (key: string, fallback: number) => {
    const value = read(key);
    return /^\d*\.?\d+px$/.test(value) ? Number.parseFloat(value) : fallback;
  };
  return {
    duration: parseDuration(read('duration'), 450),
    easing: read('easing') || EASING,
    height: px('height', 3),
    inset: px('inset', 16),
    minWidth: px('min-width', 24),
  };
}

export const avTabIndicatorFeature: ThemeFeature = {
  id: 'av-tab-indicator',
  mount({ disposables }) {
    disposables.add(insertStyle(STYLE_ID, CSS));
    let stop: (() => void) | undefined;
    const start = (event: MouseEvent) => {
      if (!(event.target instanceof Element)) return;
      const item = event.target.closest<HTMLElement>(ITEM);
      if (!item || item.classList.contains('item--focus')) return;
      const bar = item.closest<HTMLElement>(BAR);
      const current = bar?.querySelector<HTMLElement>('.item--focus');
      if (!bar || !current) return;

      stop?.();
      if (reducedMotion()) return;
      const { duration, easing, height, inset, minWidth } = metrics(bar);
      if (!duration || !height) return;
      const box = (tab: HTMLElement) => {
        const rect = tab.getBoundingClientRect();
        return { left: `${rect.left + inset}px`, width: `${Math.max(minWidth, rect.width - inset * 2)}px` };
      };
      // ::after 对齐 padding box，1px 分隔线在它下方。像素取整避免细线模糊。
      const top = Math.round(bar.getBoundingClientRect().bottom - 1 - height);
      const el = document.createElement('span');
      el.className = 'theme-av-indicator';
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText = `position:fixed;top:${top}px;height:${height}px;border-radius:${height}px;background:var(--b3-theme-primary);pointer-events:none;z-index:10`;
      const frames = [box(current), box(item)];
      document.body.append(el);
      const anim = el.animate(frames, { duration, easing, fill: 'both' });

      // 同一文档里可以有多个数据库，只有原视图所在块新插入的页签栏需要隐藏。
      const owner =
        bar.closest('[data-type="NodeAttributeView"]') ??
        bar.closest('.av') ??
        bar.closest('.av__header')?.parentElement ??
        bar.parentElement?.parentElement;
      let hidden = bar;
      hidden.setAttribute(HIDE_ATTR, '');
      const observer = new MutationObserver((records) => {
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
      });
      if (owner) observer.observe(owner, { childList: true, subtree: true });

      const finish = () => {
        if (stop !== finish) return;
        stop = undefined;
        observer.disconnect();
        window.clearTimeout(timer);
        anim.onfinish = anim.oncancel = null;
        anim.cancel();
        el.remove();
        hidden.removeAttribute(HIDE_ATTR);
      };
      stop = finish;
      anim.onfinish = anim.oncancel = finish;
      const timer = window.setTimeout(finish, duration + 350);
    };

    document.addEventListener('click', start, true);
    disposables.add(
      toDisposable(() => {
        document.removeEventListener('click', start, true);
        stop?.();
      })
    );
  },
};
