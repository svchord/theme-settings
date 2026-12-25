import { VARS_CHANGED_EVENT } from '../apply/applier';
import { addDisposableListener } from '../dom';
import { toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';

const DEFAULT_SELECTOR = '.b3-slider';
const RATIO_PROPERTY = '--slider-ratio';
/** 插件写在 input 父级上的测量值，主题据此用 CSS calc 摆放轨道和手柄。 */
const GEOMETRY_PROPERTIES = [RATIO_PROPERTY, '--slider-x', '--slider-y', '--slider-along', '--slider-across'] as const;
/** 主题在自己身上声明的几何参数。轨道和手柄是 input 的兄弟元素，继承不到
 *  input 的属性，所以这里把它们镜像到父级，主题直接写在 .b3-slider 上即可。 */
const THEME_PROPERTIES = [
  '--slider-thumb-length',
  '--slider-thumb-thickness',
  '--slider-track-height',
  '--slider-gap',
] as const;
/** 插件按 input 的计算样式写入，供主题取用；和主题参数一起在清理时移除。 */
const COLOR_PROPERTY = '--slider-color';
const ENHANCED_CLASS = 'theme-slider--enhanced';
const TRACK_CLASS = 'theme-slider-track';
const OWNER_ATTRIBUTE = 'data-slider-owner';
/** 按住拖动期间挂在 input 上：CSS 靠它压住按压态。 */
const DRAGGING_CLASS = 'theme-slider--dragging';

/** 原生 range 的 min/max 可能为空，按 HTML 默认值处理。 */
function ratioOf(input: HTMLInputElement): number {
  const min = input.min === '' ? 0 : Number(input.min);
  const max = input.max === '' ? 100 : Number(input.max);
  const value = Number(input.value);
  if (!Number.isFinite(min) || !Number.isFinite(max) || !Number.isFinite(value) || max <= min) return 0;
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

/**
 * 滑块的轨道必须拆成两段真实元素才能给出 M3 的非对称圆角：外端 full、
 * 贴缝端 4dp。背景图只能画直角矩形，所以这里把 active/inactive 两段和
 * 视觉 thumb 都做成绝对定位的 span，几何由 JS 算、圆角和颜色由主题 CSS 给。
 * 进度写成 --slider-ratio。动态滚动条不再旋转，靠 writing-mode: vertical-lr
 * 把同一个 input 变成纵向 range，所以这套几何按轴（vertical）切换即可复用。
 */
export const sliderFeature: ThemeFeature = {
  id: 'slider',
  mount({ root, options, disposables }) {
    const selector =
      typeof options.selector === 'string' && options.selector.trim() ? options.selector.trim() : DEFAULT_SELECTOR;
    const visuals = new Map<
      HTMLInputElement,
      {
        span: HTMLSpanElement;
        parent: HTMLElement;
        active: HTMLSpanElement;
        inactive: HTMLSpanElement;
      }
    >();

    const parents = new Map<HTMLElement, { count: number; original: Map<string, string> }>();
    /* ResizeObserver 在布局完成后回调，布局树干净，此时量 clientWidth/offsetLeft 不触发重排。 */
    const resizeObserver =
      typeof ResizeObserver === 'function' ? new ResizeObserver(() => scheduleSyncAll(true)) : undefined;

    const removeVisual = (input: HTMLInputElement): void => {
      const visual = visuals.get(input);
      if (!visual) return;
      input.classList.remove(ENHANCED_CLASS);
      input.removeAttribute(OWNER_ATTRIBUTE);
      resizeObserver?.unobserve(input);
      visual.span.remove();
      visual.active.remove();
      visual.inactive.remove();
      visuals.delete(input);
      const parent = visual.parent;
      const saved = parents.get(parent);
      if (!saved || --saved.count > 0) return;
      resizeObserver?.unobserve(parent);
      for (const [name, value] of saved.original) {
        if (name === 'position' && parent.style.position !== 'relative') continue;
        parent.style.setProperty(name, value);
      }
      parents.delete(parent);
    };

    const sync = (input: HTMLInputElement, measureGeometry = false, mirrorColor = true): void => {
      const parent = input.parentElement;
      if (!parent || !root.contains(input)) return removeVisual(input);
      const visual = visuals.get(input);
      if (
        visual &&
        (visual.parent !== parent ||
          [visual.span, visual.active, visual.inactive].some((el) => el.parentElement !== parent))
      )
        removeVisual(input);
      let created = false;
      if (!visuals.has(input)) {
        created = true;
        /* 热重载或页面重绘会留下没人认领的装饰层（visuals 已随旧模块销毁），
         * 不清掉会和新元素叠成两份、把轨道宽度盖成 0。装饰层按 input 的
         * 归属标记区分，同一父级下其它滑块的装饰层不受影响。 */
        const currentOwner = input.dataset.sliderOwner ?? '';
        for (const orphan of Array.from(parent.children)) {
          if (!orphan.classList.contains('theme-slider-thumb-visual') && !orphan.classList.contains(TRACK_CLASS))
            continue;
          if (orphan.getAttribute(OWNER_ATTRIBUTE) === currentOwner) orphan.remove();
        }
        const saved = parents.get(parent);
        if (saved) saved.count += 1;
        else {
          const properties = [...GEOMETRY_PROPERTIES, ...THEME_PROPERTIES, COLOR_PROPERTY];
          const original = new Map<string, string>(
            properties.map((name) => [name, parent.style.getPropertyValue(name)])
          );
          if (getComputedStyle(parent).position === 'static') {
            original.set('position', parent.style.position);
            parent.style.position = 'relative';
          }
          parents.set(parent, { count: 1, original });
          resizeObserver?.observe(parent);
        }
        const span = document.createElement('span');
        span.className = 'theme-slider-thumb-visual';
        span.setAttribute('aria-hidden', 'true');
        /* 只写布局必需的三个属性。形状和颜色是设计选择，内联写死会让第三方
         * 主题只能靠 !important 覆盖。 */
        span.style.cssText = 'position:absolute;pointer-events:none;z-index:2;';

        /* 两段轨道：只有真实 border-radius 才能给出 M3 的非对称圆角。 */
        const makeTrack = (modifier: string): HTMLSpanElement => {
          const element = document.createElement('span');
          element.className = `${TRACK_CLASS} ${TRACK_CLASS}--${modifier}`;
          element.setAttribute('aria-hidden', 'true');
          element.style.zIndex = '1';
          return element;
        };
        const active = makeTrack('active');
        const inactive = makeTrack('inactive');

        /* 归属标记：热重载后靠它认出哪些装饰层属于当前 input。 */
        const owner = String(Math.random()).slice(2);
        input.dataset.sliderOwner = owner;
        for (const element of [active, inactive, span]) element.setAttribute(OWNER_ATTRIBUTE, owner);

        parent.append(active, inactive, span);
        visuals.set(input, { span, parent, active, inactive });
        resizeObserver?.observe(input);
      }

      /* 比例是纯数学，永远即时更新（滑块跟手）；布局几何只在首次挂载、ResizeObserver 或窗口
       * resize 时测量——数值和换色都不改盒子尺寸，在 input / 拖动 rAF 里读 clientWidth/offsetLeft
       * 会在刚重写的 <style> 之上强制全文档同步重排（实测单次 ~110ms）。 */
      parent.style.setProperty(RATIO_PROPERTY, ratioOf(input).toFixed(4));
      if (created || measureGeometry) {
        const vertical = input.clientHeight > input.clientWidth;
        const along = vertical ? input.clientHeight : input.clientWidth;
        const across = vertical ? input.clientWidth : input.clientHeight;
        parent.style.setProperty('--slider-x', input.offsetLeft + 'px');
        parent.style.setProperty('--slider-y', input.offsetTop + 'px');
        parent.style.setProperty('--slider-along', along + 'px');
        parent.style.setProperty('--slider-across', across + 'px');
        const style = getComputedStyle(input);
        for (const name of THEME_PROPERTIES) {
          const value = style.getPropertyValue(name).trim();
          if (value) parent.style.setProperty(name, value);
        }
        parent.style.setProperty(COLOR_PROPERTY, style.color);
      } else if (mirrorColor) {
        /* 镜像 input 的 color：手柄是 input 的兄弟元素，继承不到它自己的 color，主题只能从父级取。
         * getComputedStyle 只触发样式计算不触发布局，比读几何属性轻得多。 */
        parent.style.setProperty(COLOR_PROPERTY, getComputedStyle(input).color);
      }
      // 主题凭这个标记隐藏原生轨道；替代节点与几何未就绪时要保留原生视觉。
      if (!input.classList.contains(ENHANCED_CLASS)) input.classList.add(ENHANCED_CLASS);
    };

    const matches = (target: Element) => target.matches(selector);
    const hasMatchingDescendant = (node: Element) => node.querySelector(selector) !== null;

    const syncAll = (measureGeometry = false): void => {
      const found = root.querySelectorAll<HTMLInputElement>(selector);
      const current = new Set<HTMLInputElement>();
      for (const input of found) {
        if (!(input instanceof HTMLInputElement)) continue;
        current.add(input);
        sync(input, measureGeometry);
      }
      for (const input of visuals.keys()) {
        if (!current.has(input)) removeVisual(input);
      }
    };

    const onInput = (event: Event): void => {
      if (!(event.target instanceof HTMLInputElement) || !matches(event.target)) return;
      sync(event.target);
      /* 捕获阶段先于面板写调色板变量，这里读到的还是旧色；下一拍再整体重读一次，
         其余滑块的 thumb 颜色也才能跟上。 */
      scheduleSyncAll();
    };

    let timer: number | undefined;
    let pendingMeasure = false;
    const scheduleSyncAll = (measureGeometry = false): void => {
      pendingMeasure = pendingMeasure || measureGeometry;
      if (timer !== undefined) return;
      timer = window.setTimeout(() => {
        timer = undefined;
        const measure = pendingMeasure;
        pendingMeasure = false;
        syncAll(measure);
      }, 0);
    };

    disposables.add(addDisposableListener(root, 'input', onInput, { capture: true }));
    disposables.add(addDisposableListener(root, 'change', onInput, { capture: true }));

    /* 触屏上思源会接管滑动条：pointerdown 里 preventDefault 掉原生 range 拖动，
     * 再用 pointermove 直接给 input.value 赋值（见主程序 protyle-scroll 的
     * pointerdown/pointermove 处理）。给 .value 赋值不会派发 input 事件，
     * 装饰层收不到任何通知，拖动期间就完全不动，直到松手 setIndex 才跳一次。
     * 所以在按住期间用 rAF 轮询重算，松手时补最后一帧。 */
    let dragInput: HTMLInputElement | null = null;
    let dragFrame = 0;
    const stopDrag = (): void => {
      if (dragFrame !== 0) cancelAnimationFrame(dragFrame);
      dragFrame = 0;
      if (dragInput) {
        dragInput.classList.remove(DRAGGING_CLASS);
        sync(dragInput);
      }
      dragInput = null;
    };
    const tickDrag = (): void => {
      if (!dragInput) return;
      // 拖动期间每帧只写 --slider-ratio，不读样式也不读几何，避免与其它 rAF 换色写样式叠加触发强制重排。
      sync(dragInput, false, false);
      dragFrame = requestAnimationFrame(tickDrag);
    };
    const onPointerDown = (event: Event): void => {
      if (!(event.target instanceof HTMLInputElement) || !matches(event.target)) return;
      stopDrag();
      dragInput = event.target;
      dragInput.classList.add(DRAGGING_CLASS);
      dragFrame = requestAnimationFrame(tickDrag);
    };
    disposables.add(addDisposableListener(root, 'pointerdown', onPointerDown, { capture: true }));
    disposables.add(addDisposableListener(document, 'pointerup', stopDrag, { capture: true }));
    disposables.add(addDisposableListener(document, 'pointercancel', stopDrag, { capture: true }));
    /* 兜底：思源在 pointerdown 里 setPointerCapture 后事件会被重定向，
     * 万一漏了 pointerup，拖动状态会永久残留（手柄一直停在 2dp）。
     * 这里在每次指针移动时校正：没有按键按下就强制收尾。 */
    disposables.add(
      addDisposableListener(
        document,
        'pointermove',
        (event: Event) => {
          if (dragInput === null) return;
          if (event instanceof PointerEvent && event.buttons === 0) stopDrag();
        },
        { capture: true, passive: true }
      )
    );
    /* 页面切走/失焦时也要收尾，否则类名会留到下次交互。 */
    disposables.add(addDisposableListener(window, 'blur', stopDrag));
    disposables.add(addDisposableListener(window, 'resize', () => scheduleSyncAll(true)));
    /* 装饰 thumb 的颜色取自计算样式；换种子色后必须重读，否则内联颜色停在旧值。 */
    disposables.add(addDisposableListener(document, VARS_CHANGED_EVENT, () => scheduleSyncAll()));

    /* 思源滚动文档时走 setCurrentIndex：直接给 input.value 赋值，不派发 input/change，
     * 也不改 value 属性，所以事件监听和 value 的 attributeFilter 都收不到。
     * 但它改完 value 必然紧跟 updateLabel()，把 "Blocks a/b" 写进滚动条容器的
     * aria-label——那是真实的属性变更，观察它就够，不必去改 input 的取值行为。 */
    const LABEL_ATTRIBUTE = 'aria-label';
    const isBarLabel = (element: Element): boolean =>
      element.hasAttribute(LABEL_ATTRIBUTE) && element.querySelector(selector) !== null;

    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === 'attributes') {
          const target = record.target;
          if (!(target instanceof Element)) continue;
          // 明暗改变只替换主题令牌，插件变量 CSS 相同时不会再广播。
          if (target === root || matches(target) || isBarLabel(target)) return scheduleSyncAll();
          continue;
        }
        for (const node of record.removedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.hasAttribute(OWNER_ATTRIBUTE) || matches(node) || hasMatchingDescendant(node))
            return scheduleSyncAll();
        }
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (matches(node) || hasMatchingDescendant(node)) return scheduleSyncAll();
        }
      }
    });
    observer.observe(root, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['min', 'max', 'value', LABEL_ATTRIBUTE, 'data-theme-mode'],
    });
    disposables.add(
      toDisposable(() => {
        observer.disconnect();
        resizeObserver?.disconnect();
        stopDrag();
        if (timer !== undefined) window.clearTimeout(timer);
        for (const input of [...visuals.keys()]) removeVisual(input);
      })
    );

    syncAll();
  },
};
