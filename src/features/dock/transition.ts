import { motionTiming } from '../motion';
import {
  centerOf,
  cssProperty,
  currentTabPad,
  sizeProperty,
  slideOffset,
  snapshot,
  syncRail,
  tabPadHost,
  tabPadSlot,
  targetTabPad,
  type DockLook,
  type DockSnapshot,
} from './geometry';

type DockMode = 'resize' | 'enter' | 'exit';

/* 固定态和内容页的圆角共用 --ts-layout-*，旧主题只声明 --ts-dock-resize-* 时仍可用。
   尺寸补间会改 flex 布局，必须用无过冲的 layout-spatial；过冲会把中心区压窄，
   让刚好铺满的内容多折一行、闪出纵向滚动条。进入动效的位移是视觉运动，仍可用官方 spatial 档。 */
function dockTiming(el: HTMLElement, mode: DockMode) {
  const cs = getComputedStyle(el);
  const prefix = '--ts-dock-' + mode;
  if (mode === 'resize') return motionTiming(cs, 'layout-spatial', '--ts-layout', prefix);
  return motionTiming(cs, mode === 'enter' ? 'default-spatial' : 'fast-effects', prefix);
}

/** 固定/浮动切换时补间的属性。top 单独处理，因为定位模型会变。 */
const PIN_PROPERTIES = ['width', 'height', 'borderRadius'] as const;

interface DockTransition {
  main: Animation;
  stop: () => void;
}

const running = new WeakMap<HTMLElement, DockTransition>();

export interface DockInterruption {
  kind: 'pin' | 'visibility';
  duration?: number;
  progress?: number | null;
  look: DockLook;
  center: DOMRect | null;
  tabPad: number;
  size?: number;
  translate: string;
  opacity: string;
}

/** 反向/连续切换时，在取消上一条 WAAPI 前记录当前画面，供下一条从这里续播。 */
export function captureDockInterruption(el: HTMLElement, position: string): DockInterruption | undefined {
  const transition = running.get(el);
  if (!transition) return undefined;
  const timing = transition.main.effect?.getComputedTiming();
  const cs = getComputedStyle(el);
  const rect = el.getBoundingClientRect();
  const baseLook = snapshot(el);
  const size = Number.parseFloat(cs[sizeProperty(position)]);
  return {
    kind: el.classList.contains('layout__dock--pinning') ? 'pin' : 'visibility',
    duration: typeof timing?.duration === 'number' ? timing.duration : undefined,
    progress: timing?.progress ?? undefined,
    /* WAAPI 补间的尺寸/位置以画面几何为准，getBoundingClientRect 在真实浏览器里
       也包含正在播放的动画值。 */
    look: { ...baseLook, top: rect.top, width: rect.width + 'px', height: rect.height + 'px' },
    center: centerOf(el)?.getBoundingClientRect() ?? null,
    tabPad: currentTabPad(el, position),
    size: Number.isFinite(size) ? size : undefined,
    translate: cs.translate,
    opacity: cs.opacity,
  };
}

export function stopDock(el: HTMLElement): void {
  running.get(el)?.stop();
}

export function isDockAnimating(el: HTMLElement): boolean {
  return running.has(el);
}

// WAAPI 取消时不触发 finish，必须同步释放冻结与过渡锁。
function track(el: HTMLElement, animations: (Animation | null | undefined)[], restore: () => void): void {
  const main = animations.find((animation) => animation != null);
  if (!main) {
    restore();
    return;
  }
  const finish = main.onfinish;
  const release = () => {
    running.delete(el);
    main.oncancel = main.onfinish = null;
    restore();
  };
  const stop = () => {
    if (running.get(el)?.main !== main) return;
    release();
    for (const anim of animations) {
      if (!anim) continue;
      anim.onfinish = null;
      if (anim.playState === 'running' || anim.playState === 'paused') anim.cancel();
    }
  };
  running.set(el, { main, stop });
  main.oncancel = stop;
  main.onfinish = (event) => {
    if (running.get(el)?.main !== main) return;
    finish?.call(main, event);
    release();
  };
}

interface TabPadAnimation {
  animation: Animation | null;
  tabPad: number;
}

function animateTabPad(
  dockEl: HTMLElement,
  position: string,
  timing: { duration: number; easing: string },
  /* 起点必须在切换前取好：宿主会同步/异步更新 padding，
     之后读「当前值」拿到的可能已经是终值，补间会被判定成没变化而跳过。 */
  fromValue: number
): TabPadAnimation {
  const finalSize = dockEl.classList.contains('layout--float')
    ? 0
    : Number.parseFloat(dockEl.style[sizeProperty(position)]) || 0;
  const target = targetTabPad(dockEl, position, finalSize);
  if (!target) {
    /* 顶栏融合关闭（或找不到 #drag）时这里不该有让位。
       把可能残留的内联值清掉，免得从上次「融合开启」的状态带过来。 */
    const host = tabPadHost(dockEl, position);
    const slot = host ? tabPadSlot(host, position) : null;
    if (slot) slot.el.style.removeProperty(cssProperty(slot.property));
    return { animation: null, tabPad: 0 };
  }

  /* 目标值一律用几何推算，不信宿主的当前内联值：它是上一个状态留下的
     （关着的时候内联还停在 144px），拿它当目标会算出"没变化"而跳过补间。 */
  const value = target.value;
  const current = fromValue;
  const commit = () => {
    /* 把终值钉住：宿主开合侧窗时要晚 ~300ms 才写，不写回内联的话
       动画播完回落到旧值，等于白补一次。0 按宿主的约定写成空串。 */
    if (value > 0) target.slot.el.style[target.slot.property] = value + 'px';
    else target.slot.el.style.removeProperty(cssProperty(target.slot.property));
  };
  if (timing.duration === 0 || Math.abs(value - current) < 1) {
    commit();
    return { animation: null, tabPad: value };
  }

  const anim = target.slot.el.animate(
    [{ [target.slot.property]: current + 'px' }, { [target.slot.property]: value + 'px' }],
    timing
  );
  anim.onfinish = commit;
  return { animation: anim, tabPad: value };
}

/* 固定/浮动切换时，停靠栏让出的那块空间由中间区补上，宿主是硬跳变
   （它只给停靠栏自己加了 width 过渡）。这里按切换前后中间区的实际位移补一段
   margin 动画：中间区宽度随 flex 重新分配，是真实的布局过渡，不是位移假象。 */
const centerRunning = new WeakMap<HTMLElement, Animation>();

function stopCenter(center: HTMLElement): void {
  const anim = centerRunning.get(center);
  if (!anim) return;
  centerRunning.delete(center);
  anim.cancel();
}

/**
 * 中间区补间。
 *
 * 左右侧窗可能在同一帧里都改变（响应式自动浮动会一次重排两条），也可能在上一条
 * 补间中途再次切换。每次都从当前画面上的矩形出发，取消旧补间后按基准布局重新
 * 计算左右和底部边距，把仍在途的变化一并续上。
 */
function animateCenter(
  center: HTMLElement,
  before: DOMRect,
  timing: { duration: number; easing: string }
): Animation | undefined {
  stopCenter(center);
  const base = center.getBoundingClientRect();
  const cs = getComputedStyle(center);
  const offsets = [
    { property: 'marginLeft' as const, offset: before.left - base.left },
    { property: 'marginRight' as const, offset: base.right - before.right },
    { property: 'marginBottom' as const, offset: base.bottom - before.bottom },
  ];
  const from: Record<string, string> = {};
  const to: Record<string, string> = {};
  for (const { property, offset } of offsets) {
    if (Math.abs(offset) < 1) continue;
    const margin = Number.parseFloat(cs[property]) || 0;
    from[property] = `${margin + offset}px`;
    to[property] = `${margin}px`;
  }
  if (!Object.keys(from).length) return;

  const anim = center.animate([from, to], timing);
  centerRunning.set(center, anim);
  /* 只从表里摘掉，不 cancel：动画已经播完，终值和内联值一致（base），
     默认 fill: none 播完就自动脱离效果栈，多调一次 cancel 只会额外触发
     一次中心区子树的样式重算——那就是动画结束那一下的卡顿。 */
  anim.onfinish = () => {
    if (centerRunning.get(center) === anim) centerRunning.delete(center);
  };
  anim.oncancel = () => {
    if (centerRunning.get(center) === anim) centerRunning.delete(center);
  };
  return anim;
}

/**
 * 固定态是 static、浮动态是 fixed，top 的基准不同，纯 CSS 无法跨定位模型插值，
 * 只能用 WAAPI 补这段差值；其余几何属性放进同一组关键帧，阴影单独补间以免颜色过冲。
 *
 * 宿主已经先把目标态写进 DOM；这里用 before/after 两份稳定快照补回过渡起点。
 */
export function animatePin(
  el: HTMLElement,
  position: string,
  before: DockSnapshot,
  after: DockSnapshot,
  interruption?: DockInterruption
): void {
  syncRail(position);
  // 取消动画前已经由观察器记录当前画面；这里用那份画面作为下一段起点。
  if (interruption?.kind === 'pin') {
    before = {
      ...before,
      look: interruption.look,
      center: interruption.center ?? before.center,
      tabPad: interruption.tabPad,
    };
  }
  const center = centerOf(el);
  const beforeCenter = before.center;
  const beforeTabPad = before.tabPad;
  stopDock(el);
  el.style.transition = 'none';
  if (after.visible) el.style.removeProperty('pointer-events');
  else el.style.pointerEvents = 'none';

  const toStatic = !after.float && before.float;
  const toFixed = after.float && !before.float;

  const timing = dockTiming(el, 'resize');
  // 与中心区圆角的 CSS 反向过渡一致。二次反向时，上段本身可能已缩短。
  if (
    (toStatic || toFixed) &&
    interruption?.kind === 'pin' &&
    interruption.progress != null &&
    typeof interruption.duration === 'number'
  ) {
    timing.duration -= Math.min(timing.duration, interruption.duration) * (1 - interruption.progress);
  }
  if (timing.duration === 0) {
    if (center) stopCenter(center);
    after.tabPad = animateTabPad(el, position, timing, beforeTabPad).tabPad;
    el.style.transition = after.transition;
    return;
  }
  let centerAnim: Animation | undefined;
  if (center && beforeCenter) {
    centerAnim = animateCenter(center, beforeCenter, timing);
  }
  const tab = animateTabPad(el, position, timing, beforeTabPad);
  after.tabPad = tab.tabPad;
  const tabAnim = tab.animation;

  /* 空面板不补外观：0 宽度的盒子上补 box-shadow，看到的就只有一条阴影带——
     固定 → 浮动、浮动 → 固定两个方向都一样。尺寸和位置照补，它们本来就看不见。 */
  const empty = after.panels.length === 0;
  const beforeLook = before.look;
  const afterLook = after.look;
  const frames: Record<string, [string, string]> = {};
  for (const property of PIN_PROPERTIES) {
    if (empty && property === 'borderRadius') continue;
    if (beforeLook[property] !== afterLook[property]) frames[property] = [beforeLook[property], afterLook[property]];
  }

  const topDelta = afterLook.top - beforeLook.top;
  let tempTop: string | null = null;
  const hostStyle = { position: el.style.position, left: el.style.left, top: el.style.top, zIndex: el.style.zIndex };

  if (toFixed) {
    tempTop = beforeLook.top + 'px';
    el.style.top = tempTop;
    if (Math.abs(topDelta) >= 1) frames['top'] = [beforeLook.top + 'px', afterLook.top + 'px'];
  } else if (toStatic) {
    /* 固定态是 static：用 position:relative + top 补差值。left:auto 防止 base.css
       的 left:0 在 relative 下被激活，把面板整体左移。 */
    tempTop = beforeLook.top - afterLook.top + 'px';
    el.style.position = 'relative';
    el.style.left = 'auto';
    el.style.top = tempTop;
    if (Math.abs(topDelta) >= 1) frames['top'] = [tempTop, '0px'];
    /* 浮动态的 z-index 在宿主切回固定态时被清成 auto，dock 回到文档流后
       变成中间区的前一个兄弟节点——同层级、后出现的 center 画在上面，
       于是滑回去的整段路上都被内容页盖住（实测 56 帧里 18 帧）。
       临时层级与浮动态的 z-10 对齐，否则编辑区内的面包屑（5）、
       分隔条（6）和编辑工具条（7）仍会盖住滑回中的 dock。 */
    el.style.zIndex = '10';
  }

  const shadow =
    !empty && beforeLook.boxShadow !== afterLook.boxShadow ? [beforeLook.boxShadow, afterLook.boxShadow] : null;
  const keys = Object.keys(frames);
  /* 观察器模式下宿主目标态已经先写进 DOM；只撤销仍是本段动画写入的临时值，
     反向切换时不能把宿主刚写好的目标定位一并抹掉。 */
  const restoreStyle = (property: 'position' | 'left' | 'top' | 'zIndex', temp: string, host: string): void => {
    if (el.style[property] !== temp) return;
    el.style[property] = host;
  };
  const restore = (): void => {
    el.classList.remove('layout__dock--pinning');
    el.style.transition = after.transition;
    if (toFixed && tempTop) restoreStyle('top', tempTop, hostStyle.top);
    if (toStatic && tempTop) {
      restoreStyle('position', 'relative', hostStyle.position);
      restoreStyle('left', 'auto', hostStyle.left);
      restoreStyle('top', tempTop, hostStyle.top);
      restoreStyle('zIndex', '10', hostStyle.zIndex);
    }
  };

  const from: Record<string, string> = {};
  const to: Record<string, string> = {};
  for (const key of keys) {
    from[key] = frames[key]![0];
    to[key] = frames[key]![1];
  }

  const anim = keys.length ? el.animate([from, to], timing) : null;
  // 固定/浮动切换期间主题不显示固定侧窗开合的上下垫色；分屏自动浮动常和另一侧开合同时发生。
  const effects = motionTiming(getComputedStyle(el), 'default-effects');
  const shadowAnim =
    shadow && effects.duration
      ? el.animate({ boxShadow: shadow }, { ...effects, duration: Math.min(timing.duration, effects.duration) })
      : null;
  el.classList.add('layout__dock--pinning');
  track(el, [anim, tabAnim, centerAnim, shadowAnim], restore);
}

export function animateVisibility(
  el: HTMLElement,
  position: string,
  before: DockSnapshot,
  after: DockSnapshot,
  interruption?: DockInterruption
): void {
  const shown = after.visible;
  const sizingProperty = after.float ? null : sizeProperty(position);
  const sizeChanged = sizingProperty ? Math.abs(after.sizeValue - before.sizeValue) >= 1 : false;
  if (!sizeChanged && before.visible === after.visible) return;

  // 浮动态被中断时，当前画面上的位移和透明度只能从 computed style 读。
  const fromTranslate = after.float && interruption ? interruption.translate : undefined;
  const fromOpacity = after.float && interruption ? interruption.opacity : undefined;
  const beforeSize = before.sizeValue;
  const target = after.sizeValue;
  const beforeTabPad = interruption?.tabPad ?? before.tabPad;
  const panelsBefore = shown ? [] : before.panels;
  /* 收起要在宿主改内联宽度之前量：改完侧窗就塌成 0，量到的是 0。
     打开反过来，此时面板还藏在 fn__none 里量不到，用宿主刚写的目标宽度。 */
  const panelSizes = new Map<HTMLElement, number>();
  if (sizingProperty && !shown) {
    for (const panel of panelsBefore) {
      if (panel.isConnected) panelSizes.set(panel, panel.getBoundingClientRect()[sizingProperty]);
    }
  }

  /* 反向时内联尺寸是上次的目标值，取消动画前才能读到当前画面上的尺寸。 */
  const interruptedSize =
    sizingProperty && sizeChanged && interruption?.kind === 'visibility' && interruption.size !== undefined
      ? interruption.size
      : null;
  stopDock(el);
  if (after.float) syncRail(position);

  /* 固定态开合时面板内容都比侧窗宽，列表会在底部闪横向滚动条；整段尺寸动画期间裁掉。 */
  el.classList.toggle('layout__dock--resizing', sizingProperty !== null);
  el.style.pointerEvents = shown ? '' : 'none';
  /* 宿主 .layout--float 自带 opacity 过渡，会和这里的动画抢：动画结束时 cancel
     回落到内联值，CSS 过渡还在半路，观感上是一帧回吐。只在动画期间关掉它，
     结束后恢复，别动 dock 上其他的过渡（固定态的开合宽度动画就靠 transition）。 */
  el.style.transition = 'none';

  /* 固定态只补尺寸，不做淡入淡出：面板是被压窄收起来的，不是"消失"，
     中途变透明反而不像收起。浮动才是飞出屏幕，那才需要配淡出。
     收起态不写进内联：动画结束 cancel 后 translate 回落到 0，但那时 opacity
     已经是 0，跳回看不见。这样固定/浮动切换就不用额外清位移。 */
  const offset = after.float ? slideOffset(position) : '';
  const fade = after.float;

  const timing = dockTiming(el, fade ? (shown ? 'enter' : 'exit') : 'resize');
  const sizeFrames: Keyframe[] | null = (() => {
    if (!sizingProperty) return null;
    const current = interruptedSize ?? beforeSize;
    if (Math.abs(target - beforeSize) < 1) return null;
    /* CSS 反向过渡按剩余距离缩短时长，宽度与页签让位也要一起缩短。 */
    if (interruptedSize !== null && Math.abs(target - beforeSize) > 0) {
      timing.duration *= Math.min(1, Math.abs(target - current) / Math.abs(target - beforeSize));
    }
    return [{ [sizingProperty]: current + 'px' }, { [sizingProperty]: target + 'px' }];
  })();

  // 显隐的终点由 after.visible 决定，尺寸始终从当前值到宿主写入的目标。
  let anim: Animation | undefined;
  let fadeAnim: Animation | undefined;
  if (fade && timing.duration > 0) {
    const effects = motionTiming(getComputedStyle(el), 'fast-effects');
    const start = fromTranslate && fromTranslate !== 'none' ? fromTranslate : shown ? offset : '0 0';
    anim = el.animate([{ translate: start }, { translate: shown ? '0 0' : offset }], timing);
    if (effects.duration) {
      fadeAnim = el.animate([{ opacity: fromOpacity || (shown ? 0 : 1) }, { opacity: shown ? 1 : 0 }], {
        ...effects,
        duration: Math.min(timing.duration, effects.duration),
      });
    }
  }
  const sizeAnim = sizeFrames && timing.duration > 0 ? el.animate(sizeFrames, timing) : null;

  // 宿主收起时立即隐藏面板。动画期间先恢复可见并冻结尺寸，避免文字逐帧换行。
  const frozenPanels: HTMLElement[] = [];
  if (sizingProperty && sizeAnim) {
    /* 打开时面板还带着 fn__none（宿主稍后才摘），visiblePanels 会一个都取不到；
       直接按 class 取，尺寸写在 display:none 的元素上不产生副作用。 */
    const panels = shown
      ? (Array.from(el.children) as HTMLElement[]).filter((c) => c.classList.contains('fn__flex-1'))
      : panelsBefore;
    const size = shown ? target : before.panelSize || Math.max(0, ...panels.map((panel) => panelSizes.get(panel) ?? 0));
    if (size >= 1) {
      /* 写内联会被宿主随后的整条 style 覆盖（它开合时会重写面板的 style 属性），
         所以尺寸走侧窗上的自定义属性 + 样式表 !important，宿主碰不到。 */
      el.style.setProperty('--ts-dock-panel-size', size + 'px');
      el.dataset.tsDockFreeze = sizingProperty;
      for (const panel of panels) {
        if (!panel.isConnected) continue;
        frozenPanels.push(panel);
        /* 收起时宿主已经把面板打成 fn__none，需要点名放回来；打开时它是自己变可见的，
           不能加这个 class——同级的另一个面板也会被一起撑开。 */
        if (!shown) panel.classList.add('layout__dock-panel--kept');
      }
    }
  }

  /* 和固定/浮动切换共用同一个补间入口，两个场景的观感才一致。 */
  const tab = sizingProperty ? animateTabPad(el, position, timing, beforeTabPad) : null;
  if (tab) after.tabPad = tab.tabPad;
  const tabAnim = tab?.animation ?? null;

  /* 固定态宿主写的是 opacity: 0，但面板宽度收完就看不见了，不需要它。
     直接清掉内联值，让面板保持不透明直到宽度归零。 */
  if (!fade) {
    el.style.opacity = '';
    after.opacity = '';
  }

  track(el, [anim, sizeAnim, tabAnim, fadeAnim], () => {
    el.classList.remove('layout__dock--resizing');
    el.style.transition = after.transition;
    for (const panel of frozenPanels) panel.classList.remove('layout__dock-panel--kept');
    delete el.dataset.tsDockFreeze;
    el.style.removeProperty('--ts-dock-panel-size');
  });
}
