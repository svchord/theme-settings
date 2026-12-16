import { toDisposable } from '../lifecycle';
import { motionTiming } from './motion';
import type { ThemeFeature } from './types';

const DEFAULT_SELECTOR = '.item__preview';
const FULLSCREEN_CLASS = 'item__preview--fullscreen';
const PLACEHOLDER_CLASS = 'theme-preview-zoom-placeholder';

interface Running {
  animation: Animation;
  background: Animation;
  closing: boolean;
  transition: string;
}

// 用全屏 contain 画面等比缩放到缩略图的 cover，再裁掉多余部分。
// 同时插值非等比 transform 和 background-size 会在中途拉伸图片。
function thumbnailFrame(target: HTMLElement, small: DOMRect, large: DOMRect): Keyframe {
  const style = getComputedStyle(target);
  const url = /^url\(["']?(.*?)["']?\)$/.exec(style.backgroundImage)?.[1];
  const image = new Image();
  if (url) image.src = url;
  const { naturalWidth: width, naturalHeight: height } = image;
  const scale =
    width && height
      ? Math.max(small.width / width, small.height / height) / Math.min(large.width / width, large.height / height)
      : Math.max(small.width / large.width, small.height / large.height);
  const x = (large.width - small.width / scale) / 2;
  const y = (large.height - small.height / scale) / 2;
  const dx = small.left - large.left - x * scale;
  const dy = small.top - large.top - y * scale;
  const viewport = target.parentElement?.getBoundingClientRect();
  const clipped = viewport?.height ? Math.min(small.height, Math.max(0, viewport.top - small.top)) : 0;
  const radius = parseFloat(style.borderTopLeftRadius) || 0;
  return {
    transformOrigin: '0 0',
    transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
    clipPath: `inset(${y + clipped / scale}px ${x}px ${y}px round ${radius / scale}px)`,
  };
}

export const previewZoomFeature: ThemeFeature = {
  id: 'preview-zoom',
  mount({ root, options, disposables }) {
    const selector =
      typeof options.selector === 'string' && options.selector.trim() ? options.selector.trim() : DEFAULT_SELECTOR;
    const running = new Map<HTMLElement, Running>();
    const placeholders = new Map<HTMLElement, HTMLElement>();
    const pending = new Map<HTMLElement, () => void>();

    const removePlaceholder = (target: HTMLElement) => {
      placeholders.get(target)?.remove();
      placeholders.delete(target);
    };

    const addPlaceholder = (target: HTMLElement, height: number) => {
      const placeholder = document.createElement('div');
      placeholder.className = PLACEHOLDER_CLASS;
      placeholder.setAttribute('aria-hidden', 'true');
      placeholder.style.height = height + 'px';
      placeholder.style.marginBottom = getComputedStyle(target).marginBottom;
      // 插在预览前以保留 .item__preview + .item__desc 的相邻规则。
      target.before(placeholder);
      placeholders.set(target, placeholder);
    };

    const restore = (target: HTMLElement, transition: string) => {
      // 在 transition:none 下结算最终高度，避免恢复时再跑一次 CSS 过渡。
      void target.offsetWidth;
      target.style.transition = transition;
    };

    const stop = (target: HTMLElement) => {
      const entry = running.get(target);
      if (!entry) return;
      running.delete(target);
      entry.animation.onfinish = entry.animation.oncancel = entry.background.oncancel = null;
      entry.animation.cancel();
      entry.background.cancel();
      if (entry.closing) {
        target.classList.remove(FULLSCREEN_CLASS);
        removePlaceholder(target);
      }
      restore(target, entry.transition);
    };

    const onClick = (event: MouseEvent) => {
      const target = event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null;
      if (!target || !root.contains(target) || pending.has(target)) return;
      const active = running.get(target);
      // 收起时借用了全屏样式。先还原宿主看到的状态，下一次点击才能重新展开。
      if (active?.closing) target.classList.remove(FULLSCREEN_CLASS);
      const closing = target.classList.contains(FULLSCREEN_CLASS);
      const { duration, easing } = motionTiming(getComputedStyle(target), 'default-spatial', '--ts-preview-zoom');
      if (!active && (!duration || typeof target.animate !== 'function')) {
        removePlaceholder(target);
        return;
      }

      const transition = target.style.transition;
      const before = target.getBoundingClientRect();
      target.style.transition = 'none';
      // 在宿主切换定位的同一轮事件内换掉占位，否则滚动锚定会把正文推回顶部。
      const placeholder = placeholders.get(target);
      if (!active) {
        if (closing) placeholder?.remove();
        else addPlaceholder(target, before.height);
      }

      const frame = requestAnimationFrame(() => {
        pending.delete(target);
        const fullscreen = target.classList.contains(FULLSCREEN_CLASS);
        if (active) {
          if (running.get(target) !== active) return;
          target.classList.add(FULLSCREEN_CLASS);
          if (fullscreen !== closing) {
            active.closing = !fullscreen;
            active.animation.reverse();
            active.background.reverse();
          }
          return;
        }
        if (fullscreen === closing || !root.contains(target)) {
          if (fullscreen && placeholder && root.contains(target)) target.before(placeholder);
          else removePlaceholder(target);
          restore(target, transition);
          return;
        }

        const small = closing ? target.getBoundingClientRect() : before;
        if (closing) {
          addPlaceholder(target, small.height);
          target.classList.add(FULLSCREEN_CLASS);
        }
        const large = target.getBoundingClientRect();
        if (!small.width || !small.height || !large.width || !large.height) {
          target.classList.toggle(FULLSCREEN_CLASS, fullscreen);
          removePlaceholder(target);
          restore(target, transition);
          return;
        }
        const style = getComputedStyle(target);
        const thumbnail = thumbnailFrame(target, small, large);
        const expanded = {
          transformOrigin: '0 0',
          transform: 'translate(0px, 0px) scale(1)',
          clipPath: `inset(0px 0px round ${style.borderTopLeftRadius || '0px'})`,
        };
        const animation = target.animate(closing ? [expanded, thumbnail] : [thumbnail, expanded], {
          duration,
          easing,
          fill: 'both',
        });
        // 背景必须单调变化，缩放和裁剪则允许超过终值。
        const effects = motionTiming(style, 'default-effects');
        const colors = ['transparent', style.backgroundColor];
        const background = target.animate(
          { backgroundColor: closing ? colors.reverse() : colors },
          {
            duration: Math.min(duration, effects.duration),
            easing: effects.easing,
            fill: 'both',
          }
        );
        running.set(target, { animation, background, transition, closing });
        const finish = () => {
          if (running.get(target)?.animation === animation) stop(target);
        };
        animation.onfinish = animation.oncancel = background.oncancel = finish;
      });
      pending.set(target, () => {
        cancelAnimationFrame(frame);
        restore(target, transition);
      });
    };

    document.addEventListener('click', onClick, true);
    disposables.add(
      toDisposable(() => {
        document.removeEventListener('click', onClick, true);
        for (const cancel of pending.values()) cancel();
        for (const element of running.keys()) stop(element);
        for (const placeholder of placeholders.values()) placeholder.remove();
        placeholders.clear();
      })
    );
  },
};
