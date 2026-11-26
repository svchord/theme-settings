import type { ThemeFeature } from './types';

const DEFAULT_SELECTOR = '.b3-button, .b3-list-item, .b3-menu__item';
const DEFAULT_CLASS = 'theme-ripple';
const CLASS_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]*$/;

// 与 Material Web ripple/internal/ripple.ts 一致的常量。
const PRESS_GROW_MS = 450;
const MINIMUM_PRESS_MS = 225;
const INITIAL_ORIGIN_SCALE = 0.2;
const PADDING = 10;
const SOFT_EDGE_MINIMUM_SIZE = 75;
const SOFT_EDGE_CONTAINER_RATIO = 0.35;
const PRESS_PSEUDO = '::after';
const ANIMATION_FILL = 'forwards';
const TOUCH_DELAY_MS = 150;
const EASING_STANDARD = 'cubic-bezier(0.2, 0, 0, 1)';

const SURFACE_CLASS = 'theme-ripple-surface';
/** 挂在宿主元素上，让主题能用一个普通 class 选择器判断"这里已经有 ripple"。 */
const HOST_CLASS = 'theme-ripple-host';
const STYLE_ID = 'theme-settings-ripple';

const STYLE_TEXT = `
.${SURFACE_CLASS} {
  border-radius: inherit;
  position: absolute;
  inset: 0;
  overflow: hidden;
  pointer-events: none;
  -webkit-tap-highlight-color: transparent;
}
.${SURFACE_CLASS}::before,
.${SURFACE_CLASS}::after {
  content: '';
  opacity: 0;
  position: absolute;
}
.${SURFACE_CLASS}::before {
  background-color: var(--theme-ripple-hover-color, currentColor);
  inset: 0;
  transition: opacity 15ms linear, background-color 15ms linear;
}
.${SURFACE_CLASS}::after {
  background: radial-gradient(
    closest-side,
    var(--theme-ripple-pressed-color, currentColor) max(calc(100% - 70px), 65%),
    transparent 100%
  );
  transform-origin: center center;
  transition: opacity 375ms linear;
}
.${SURFACE_CLASS}.hovered::before {
  opacity: var(--theme-ripple-hover-opacity, 0.08);
}
.${SURFACE_CLASS}.pressed::after {
  opacity: var(--theme-ripple-pressed-opacity, 0.1);
  transition-duration: 105ms;
}
`;

type RippleState = 'inactive' | 'touch-delay' | 'holding' | 'waiting-for-click';

interface HostRipple {
  host: HTMLElement;
  surface: HTMLElement;
  state: RippleState;
  startEvent?: PointerEvent;
  growAnimation?: Animation;
  initialSize: number;
}

const EVENTS = ['click', 'contextmenu', 'pointercancel', 'pointerdown', 'pointerenter', 'pointerleave', 'pointerup'];

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = STYLE_TEXT;
  document.head.append(style);
}

function isTouch(event: PointerEvent): boolean {
  return event.pointerType === 'touch';
}

/**
 * 完整复刻 Material Web ripple 的交互状态机：
 * 鼠标/触控笔 pointerdown 立即起波纹；触摸先等 150ms 判断是否滚动；
 * click / pointercancel / contextmenu / pointerleave 结束按压。
 */
export const rippleFeature: ThemeFeature = {
  id: 'ripple',
  title: { default: 'Ripple', 'zh-CN': '水波纹' },
  settings: [
    {
      id: 'ripple-enabled',
      type: 'switch',
      title: { default: 'Enable ripple', 'zh-CN': '启用水波纹' },
      description: {
        default: 'Shows the Material Web ripple on pointer down.',
        'zh-CN': '按下时显示 Material Web 水波纹。',
      },
      default: true,
    },
  ],
  mount({ root, options, getValues, signal }) {
    const selector =
      typeof options.selector === 'string' && options.selector.trim() ? options.selector.trim() : DEFAULT_SELECTOR;
    const className =
      typeof options.className === 'string' && CLASS_PATTERN.test(options.className.trim())
        ? options.className.trim()
        : DEFAULT_CLASS;
    const duration =
      typeof options.duration === 'number' && Number.isFinite(options.duration)
        ? Math.min(2000, Math.max(100, options.duration))
        : PRESS_GROW_MS;

    ensureStyle();

    const isEnabled = () => getValues()['ripple-enabled'] !== false;
    const forcedColors = window.matchMedia?.('(forced-colors: active)');
    const hosts = new Map<HTMLElement, HostRipple>();

    const findHost = (target: EventTarget | null): HTMLElement | null => {
      if (!(target instanceof Element)) return null;
      try {
        return target.closest<HTMLElement>(selector);
      } catch {
        return null;
      }
    };

    const createSurface = (host: HTMLElement): HTMLElement => {
      const style = getComputedStyle(host);
      if (style.position === 'static') host.style.position = 'relative';
      if (style.overflow !== 'hidden') host.style.overflow = 'hidden';
      const surface = document.createElement('span');
      surface.className = `${SURFACE_CLASS} ${className}`;
      host.append(surface);
      /*
       * 只打标记，不清宿主底色。
       * 曾经尝试在这里内联写 background-color: transparent 来"一劳永逸"地消除
       * 宿主 hover 层与 ripple 的双层叠加，但插件无法可靠区分"可清除的 hover 底色"
       * 和"必须保留的状态底色"——例如 --focus 的选中项一被 hover 就被清空，
       * 且要 hover 之后才能发现，属于静默破坏。
       * 改由主题侧逐组件清底：漏了只是视觉偏重，不会丢功能。
       */
      host.classList.add(HOST_CLASS);
      return surface;
    };

    const getHostRipple = (host: HTMLElement): HostRipple => {
      const existing = hosts.get(host);
      if (existing) return existing;
      const entry: HostRipple = {
        host,
        surface: createSurface(host),
        state: 'inactive',
        initialSize: 0,
      };
      hosts.set(host, entry);
      return entry;
    };

    const shouldReact = (entry: HostRipple, event: PointerEvent): boolean => {
      if (!event.isPrimary) return false;
      if (entry.startEvent && entry.startEvent.pointerId !== event.pointerId) return false;
      if (event.type === 'pointerenter' || event.type === 'pointerleave') return !isTouch(event);
      return isTouch(event) || event.buttons === 1;
    };

    const determineRippleSize = (entry: HostRipple): { size: number; scale: number } => {
      const rect = entry.host.getBoundingClientRect();
      const maxDim = Math.max(rect.height, rect.width);
      const softEdgeSize = Math.max(SOFT_EDGE_CONTAINER_RATIO * maxDim, SOFT_EDGE_MINIMUM_SIZE);
      const initialSize = Math.max(1, Math.floor(maxDim * INITIAL_ORIGIN_SCALE));
      const hypotenuse = Math.hypot(rect.width, rect.height);
      const maxRadius = hypotenuse + PADDING;
      entry.initialSize = initialSize;
      return { size: initialSize, scale: (maxRadius + softEdgeSize) / initialSize };
    };

    const translationFor = (entry: HostRipple, positionEvent?: Event) => {
      const rect = entry.host.getBoundingClientRect();
      const endPoint = {
        x: (rect.width - entry.initialSize) / 2,
        y: (rect.height - entry.initialSize) / 2,
      };
      let startPoint: { x: number; y: number };
      if (positionEvent instanceof PointerEvent) {
        const documentX = window.scrollX + rect.left;
        const documentY = window.scrollY + rect.top;
        startPoint = { x: positionEvent.pageX - documentX, y: positionEvent.pageY - documentY };
      } else {
        startPoint = { x: rect.width / 2, y: rect.height / 2 };
      }
      return {
        startPoint: { x: startPoint.x - entry.initialSize / 2, y: startPoint.y - entry.initialSize / 2 },
        endPoint,
      };
    };

    const startPress = (entry: HostRipple, positionEvent?: Event): void => {
      entry.surface.classList.add('pressed');
      entry.growAnimation?.cancel();
      const { size, scale } = determineRippleSize(entry);
      const { startPoint, endPoint } = translationFor(entry, positionEvent);
      const translateStart = `${startPoint.x}px, ${startPoint.y}px`;
      const translateEnd = `${endPoint.x}px, ${endPoint.y}px`;

      entry.growAnimation = entry.surface.animate(
        {
          top: [0, 0],
          left: [0, 0],
          height: [`${size}px`, `${size}px`],
          width: [`${size}px`, `${size}px`],
          transform: [`translate(${translateStart}) scale(1)`, `translate(${translateEnd}) scale(${scale})`],
        },
        {
          pseudoElement: PRESS_PSEUDO,
          duration,
          easing: EASING_STANDARD,
          fill: ANIMATION_FILL,
        }
      );
    };

    const endPress = (entry: HostRipple): void => {
      entry.startEvent = undefined;
      entry.state = 'inactive';
      const animation = entry.growAnimation;
      const playState = typeof animation?.currentTime === 'number' ? animation.currentTime : Number.POSITIVE_INFINITY;

      if (playState >= MINIMUM_PRESS_MS) {
        entry.surface.classList.remove('pressed');
        return;
      }

      window.setTimeout(() => {
        // 期间又开始了新的按压：旧的这次不再收尾。
        if (entry.growAnimation !== animation) return;
        entry.surface.classList.remove('pressed');
      }, MINIMUM_PRESS_MS - playState);
    };

    const handlePointerdown = (entry: HostRipple, event: PointerEvent): void => {
      entry.startEvent = event;
      if (!isTouch(event)) {
        entry.state = 'waiting-for-click';
        startPress(entry, event);
        return;
      }
      entry.state = 'touch-delay';
      window.setTimeout(() => {
        if (entry.state !== 'touch-delay') return;
        entry.state = 'holding';
        startPress(entry, event);
      }, TOUCH_DELAY_MS);
    };

    const handlePointerup = (entry: HostRipple, event: PointerEvent): void => {
      if (entry.state === 'holding') {
        entry.state = 'waiting-for-click';
        return;
      }
      if (entry.state === 'touch-delay') {
        entry.state = 'waiting-for-click';
        startPress(entry, entry.startEvent ?? event);
      }
    };

    const handleClick = (entry: HostRipple): void => {
      if (entry.state === 'waiting-for-click') {
        endPress(entry);
        return;
      }
      if (entry.state === 'inactive') {
        // 键盘合成的 click：没有 pointerdown，补一次完整按压。
        startPress(entry);
        endPress(entry);
      }
    };

    const onEvent = (event: Event): void => {
      if (forcedColors?.matches || !isEnabled()) return;
      const pointer = event as PointerEvent;
      if (event.type !== 'click' && event.type !== 'contextmenu' && !pointer.isPrimary) return;

      const host = findHost(event.target);
      if (!host) return;

      // pointerenter / pointerleave 会沿祖先链派发，只认目标就是宿主本身的那次。
      if (event.type === 'pointerenter' || event.type === 'pointerleave') {
        if (event.target !== host) return;
      }

      const entry = getHostRipple(host);

      switch (event.type) {
        case 'pointerenter':
          if (!shouldReact(entry, pointer)) return;
          entry.surface.classList.add('hovered');
          return;
        case 'pointerleave':
          if (!shouldReact(entry, pointer)) return;
          entry.surface.classList.remove('hovered');
          if (entry.state !== 'inactive') endPress(entry);
          return;
        case 'pointerdown':
          if (!shouldReact(entry, pointer)) return;
          handlePointerdown(entry, pointer);
          return;
        case 'pointerup':
          if (!shouldReact(entry, pointer)) return;
          handlePointerup(entry, pointer);
          return;
        case 'pointercancel':
          if (!shouldReact(entry, pointer)) return;
          endPress(entry);
          return;
        case 'contextmenu':
          endPress(entry);
          return;
        case 'click':
          handleClick(entry);
          return;
        default:
          return;
      }
    };

    for (const type of EVENTS) root.addEventListener(type, onEvent, { capture: true, signal });

    return () => {
      for (const entry of hosts.values()) {
        entry.growAnimation?.cancel();
        entry.surface.remove();
        entry.host.classList.remove(HOST_CLASS);
      }
      hosts.clear();
    };
  },
};
