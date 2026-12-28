import { reducedMotion } from './motion';
import { addDisposableListener } from '../dom';
import { watchMutations } from '../dom-mutation';
import { insertStyle, toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';

const DEFAULT_SELECTOR = '.b3-button, .b3-list-item, .b3-menu__item';
const DEFAULT_CLASS = 'theme-ripple';
const CLASS_PATTERN = /^[A-Za-z_][A-Za-z0-9_-]*$/;

// 数值取自 Compose Material3 的 RippleAnimation.kt（material3-ripple 模块）：
// 起始半径 = max(w,h) * 0.3、结束半径 = 对角线/2 + 10dp、扩张 225ms 走
// FastOutSlowIn、淡入 75ms。圆是实心的，不用渐变——渐变软边在小按钮上会把
// 圆环糊成一块纯色，看不出扩散。
const PRESS_GROW_MS = 225;
/** 起始半径占最长边的比例（Compose: getRippleStartRadius）。 */
const INITIAL_ORIGIN_SCALE = 0.3;
/** 有界 ripple 超出边界的余量（Compose: BoundedRippleExtraRadius = 10dp）。 */
const PADDING = 10;
const PRESS_PSEUDO = '::after';
const ANIMATION_FILL = 'forwards';
const TOUCH_DELAY_MS = 150;
/** Compose: FastOutSlowInEasing。 */
const EASING_STANDARD = 'cubic-bezier(0.4, 0, 0.2, 1)';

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
  /* 实心圆：Compose 用 drawCircle 画纯色，边界清晰。之前用 radial-gradient
   * 做软边，在 40px 这类小按钮上软边占比过小，整块被填成均匀色，看不出扩散。 */
  background-color: var(--theme-ripple-pressed-color, currentColor);
  border-radius: 50%;
  transform-origin: center center;
  /* Compose: FadeOutDuration = 150ms。 */
  transition: opacity 150ms linear;
}
.${SURFACE_CLASS}.hovered::before {
  opacity: var(--theme-ripple-hover-opacity, 0.08);
}
.${SURFACE_CLASS}.pressed::after {
  opacity: var(--theme-ripple-pressed-opacity, 0.1);
  /* Compose: FadeInDuration = 75ms。 */
  transition-duration: 75ms;
}
/* 提前松手要立刻到达目标透明度，已有的 CSS 过渡需要撤销。 */
.${SURFACE_CLASS}.pressed.released::after {
  transition: none;
}
@media (prefers-reduced-motion: reduce) {
  .${SURFACE_CLASS}::before, .${SURFACE_CLASS}::after, .${SURFACE_CLASS}.pressed::after {
    transition: none;
  }
  .${SURFACE_CLASS}::after {
    inset: 0;
    border-radius: inherit;
  }
}
`;

type RippleState = 'inactive' | 'touch-delay' | 'holding' | 'waiting-for-click';

interface HostRipple {
  host: HTMLElement;
  surface: HTMLElement;
  state: RippleState;
  startEvent?: PointerEvent;
  touchTimer?: number;
  growAnimation?: Animation;
  centerAnimation?: Animation;
  initialSize: number;
  originalPosition: string;
  originalOverflow: string;
  wrotePosition: boolean;
  wroteOverflow: boolean;
}

const EVENTS = ['click', 'contextmenu', 'pointercancel', 'pointerdown', 'pointerenter', 'pointerleave', 'pointerup'];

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
  mount({ root, options, disposables }) {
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

    disposables.add(insertStyle(STYLE_ID, STYLE_TEXT));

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

    /*
     * surface 是 position: absolute + inset: 0，靠宿主的定位上下文锚定。
     * 但宿主的定位状态会在 surface 建好之后变：思源重设顶栏项的内联样式时，
     * 创建那一刻写下的 position 会被清掉，surface 于是退化成相对视口，
     * 整个视口都被 hover 层盖住（表现为"移到一个按钮上，整片区域一起变灰"）。
     * 所以不能只在创建时检查一次，每次要显示之前都重新确认。
     */
    const ensurePositioned = (entry: HostRipple): void => {
      if (getComputedStyle(entry.host).position === 'static') {
        entry.host.style.position = 'relative';
        entry.wrotePosition = true;
      }
    };

    const mountSurface = (entry: HostRipple): void => {
      const { host, surface } = entry;
      const style = getComputedStyle(host);
      ensurePositioned(entry);
      if (style.overflow !== 'hidden') {
        host.style.overflow = 'hidden';
        entry.wroteOverflow = true;
      }
      surface.className = `${SURFACE_CLASS} ${className}`;
      host.append(surface);
      /* 宿主底色由主题按 .theme-ripple-host 逐组件处理，避免误清选中态背景。 */
      host.classList.add(HOST_CLASS);
    };

    const releaseHost = (entry: HostRipple): void => {
      const { host } = entry;
      window.clearTimeout(entry.touchTimer);
      entry.growAnimation?.cancel();
      entry.centerAnimation?.cancel();
      entry.surface.remove();
      host.classList.remove(HOST_CLASS);
      /* 宿主在挂载期间改过内联值时不回写，避免覆盖宿主的新状态。 */
      if (entry.wrotePosition && host.style.position === 'relative') host.style.position = entry.originalPosition;
      if (entry.wroteOverflow && host.style.overflow === 'hidden') host.style.overflow = entry.originalOverflow;
      hosts.delete(host);
    };

    const getHostRipple = (host: HTMLElement): HostRipple => {
      const existing = hosts.get(host);
      if (existing) {
        if (existing.surface.parentElement !== host || !host.classList.contains(HOST_CLASS)) mountSurface(existing);
        return existing;
      }
      const entry: HostRipple = {
        host,
        surface: document.createElement('span'),
        state: 'inactive',
        initialSize: 0,
        originalPosition: host.style.position,
        originalOverflow: host.style.overflow,
        wrotePosition: false,
        wroteOverflow: false,
      };
      mountSurface(entry);
      hosts.set(host, entry);
      return entry;
    };

    const shouldReact = (entry: HostRipple, event: PointerEvent): boolean => {
      if (!event.isPrimary) return false;
      if (entry.startEvent && entry.startEvent.pointerId !== event.pointerId) return false;
      if (event.type === 'pointerenter' || event.type === 'pointerleave') return !isTouch(event);
      return event.type !== 'pointerdown' || isTouch(event) || event.buttons === 1;
    };

    const determineRippleSize = (entry: HostRipple): { size: number; scale: number } => {
      const rect = entry.host.getBoundingClientRect();
      const maxDim = Math.max(rect.height, rect.width);
      // CSS 里圆是按直径画的，所以起始半径要乘 2。
      const initialSize = Math.max(1, Math.floor(maxDim * INITIAL_ORIGIN_SCALE * 2));
      // Compose 的结束半径是对角线的一半再加 10dp，同样换算成直径。
      const endSize = Math.hypot(rect.width, rect.height) + PADDING * 2;
      entry.initialSize = initialSize;
      return { size: initialSize, scale: endSize / initialSize };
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
      entry.surface.classList.remove('released');
      entry.surface.classList.add('pressed');
      entry.growAnimation?.cancel();
      entry.centerAnimation?.cancel();
      if (reducedMotion()) {
        entry.growAnimation = entry.centerAnimation = undefined;
        return;
      }
      const { size, scale } = determineRippleSize(entry);
      const { startPoint, endPoint } = translationFor(entry, positionEvent);
      const translateStart = `${startPoint.x}px ${startPoint.y}px`;
      const translateEnd = `${endPoint.x}px ${endPoint.y}px`;

      // 同一个 transform 只能用一条曲线。圆心匀速移动，半径按 FastOutSlowIn 扩张。
      entry.centerAnimation = entry.surface.animate(
        { translate: [translateStart, translateEnd] },
        { pseudoElement: PRESS_PSEUDO, duration, easing: 'linear', fill: ANIMATION_FILL }
      );
      entry.growAnimation = entry.surface.animate(
        {
          top: [0, 0],
          left: [0, 0],
          height: [`${size}px`, `${size}px`],
          width: [`${size}px`, `${size}px`],
          scale: ['1', String(scale)],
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
      window.clearTimeout(entry.touchTimer);
      entry.startEvent = undefined;
      entry.state = 'inactive';
      const animation = entry.growAnimation;
      const fade = () => entry.surface.classList.remove('pressed', 'released');
      if (!animation || animation.playState === 'finished' || animation.playState === 'idle') {
        fade();
        return;
      }

      // Compose 在扩张结束前保持完整的按压反馈。直接跟随扩张动画，避免另一个计时器与帧不同步。
      entry.surface.classList.add('released');
      animation.onfinish = () => {
        if (entry.growAnimation === animation) fade();
      };
    };

    const handlePointerdown = (entry: HostRipple, event: PointerEvent): void => {
      window.clearTimeout(entry.touchTimer);
      entry.startEvent = event;
      if (!isTouch(event)) {
        entry.state = 'waiting-for-click';
        startPress(entry, event);
        return;
      }
      entry.state = 'touch-delay';
      entry.touchTimer = window.setTimeout(() => {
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
        window.clearTimeout(entry.touchTimer);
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
      if (forcedColors?.matches) return;
      const pointer = event as PointerEvent;
      if (event.type !== 'click' && event.type !== 'contextmenu' && !pointer.isPrimary) return;

      const host = findHost(event.target);
      if (!host) return;

      /* pointerenter / pointerleave 不冒泡，但在 <html> 上用 capture 做委托时，会在
       * 指针实际进入/离开的那个元素上触发一次，目标是内部的 svg / use 而不是宿主。
       * 原先把「目标必须是宿主本身」当过滤条件，鼠标从图标内部移出时 pointerleave
       * 全被丢掉，hovered 类永远清不掉，按钮一直停在悬停底色上。
       * 这里改为看 relatedTarget：它还在宿主内就说明只是在子元素间移动，不算离开。 */
      if (event.type === 'pointerenter' || event.type === 'pointerleave') {
        const related = (event as PointerEvent).relatedTarget;
        if (related instanceof Node && host.contains(related)) return;
      }

      const entry = getHostRipple(host);
      ensurePositioned(entry);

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

    for (const type of EVENTS) disposables.add(addDisposableListener(root, type, onEvent, { capture: true }));

    /* 菜单项这类宿主节点移除后不会再触发指针事件，需主动回收，不能靠 Map 强引用留住。 */
    const structureObserver = watchMutations({
      childList: true,
      subtree: true,
      onRecords(records) {
        if (!hosts.size) return;
        let checkNested = false;
        for (const { removedNodes } of records) {
          for (const node of removedNodes) {
            if (!(node instanceof HTMLElement) || root.contains(node)) continue;
            const entry = hosts.get(node);
            if (entry) releaseHost(entry);
            if (node.childElementCount) checkNested = true;
          }
        }
        // 宿主重写 className 会抹掉标记。只有整棵子树被移走时才核对已挂载的按钮。
        if (checkNested) for (const entry of hosts.values()) if (!root.contains(entry.host)) releaseHost(entry);
      },
    });
    structureObserver.observe(root);

    disposables.add(
      toDisposable(() => {
        structureObserver.dispose();
        for (const entry of [...hosts.values()]) releaseHost(entry);
      })
    );
  },
};
