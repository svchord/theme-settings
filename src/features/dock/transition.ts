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
  visiblePanels,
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

export function stopDock(el: HTMLElement): void {
  running.get(el)?.stop();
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

function animateTabPad(
  dockEl: HTMLElement,
  position: string,
  timing: { duration: number; easing: string },
  /* 起点必须在切换前取好：宿主在 original() 里会同步改掉 padding，
     之后再读「当前值」拿到的已经是终值，补间会被判定成没变化而跳过。 */
  fromValue: number
): Animation | null {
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
    return null;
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
    return null;
  }

  const anim = target.slot.el.animate(
    [{ [target.slot.property]: current + 'px' }, { [target.slot.property]: value + 'px' }],
    timing
  );
  anim.onfinish = commit;
  return anim;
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
 */
export function animatePin(el: HTMLElement, position: string, original: () => void, isEmpty: () => boolean): void {
  syncRail(position);
  // stopDock 会同时撤掉临时定位、中心区和页签补间，必须在它之前复制同一帧的几何。
  const interrupted = el.classList.contains('layout__dock--pinning')
    ? running.get(el)?.main.effect?.getComputedTiming()
    : undefined;
  const before = snapshot(el);
  const center = centerOf(el);
  const beforeCenter = center?.getBoundingClientRect();
  const beforeTabPad = currentTabPad(el, position);
  stopDock(el);
  el.style.removeProperty('pointer-events');
  /* 固定态会命中宿主 .layout__dockl 的 width/margin 过渡，那条过渡和下面的 WAAPI
     抢同一批属性，起始帧会先跳一下。切换期间临时关掉，动画结束再恢复。 */
  const transition = el.style.transition;
  el.style.transition = 'none';
  try {
    original();
  } catch (error) {
    el.style.transition = transition;
    throw error;
  }
  const after = snapshot(el);

  const toStatic = after.position !== 'fixed' && before.position === 'fixed';
  const toFixed = after.position === 'fixed' && before.position !== 'fixed';

  const timing = dockTiming(el, 'resize');
  // 与中心区圆角的 CSS 反向过渡一致。二次反向时，上段本身可能已缩短。
  if ((toStatic || toFixed) && interrupted?.progress != null && typeof interrupted.duration === 'number') {
    timing.duration -= Math.min(timing.duration, interrupted.duration) * (1 - interrupted.progress);
  }
  if (timing.duration === 0) {
    if (center) stopCenter(center);
    animateTabPad(el, position, timing, beforeTabPad);
    el.style.transition = transition;
    return;
  }
  let centerAnim: Animation | undefined;
  if (center && beforeCenter) {
    centerAnim = animateCenter(center, beforeCenter, timing);
  }
  const tabAnim = animateTabPad(el, position, timing, beforeTabPad);

  /* 空面板不补外观：0 宽度的盒子上补 box-shadow，看到的就只有一条阴影带——
     固定 → 浮动、浮动 → 固定两个方向都一样。尺寸和位置照补，它们本来就看不见。 */
  const empty = isEmpty();
  const frames: Record<string, [string, string]> = {};
  for (const property of PIN_PROPERTIES) {
    if (empty && property === 'borderRadius') continue;
    if (before[property] !== after[property]) frames[property] = [before[property], after[property]];
  }

  const topDelta = after.top - before.top;

  if (toFixed) {
    el.style.top = before.top + 'px';
    if (Math.abs(topDelta) >= 1) frames['top'] = [before.top + 'px', after.top + 'px'];
  } else if (toStatic) {
    /* 固定态是 static：用 position:relative + top 补差值。left:auto 防止 base.css
       的 left:0 在 relative 下被激活，把面板整体左移。 */
    el.style.position = 'relative';
    el.style.left = 'auto';
    el.style.top = before.top - after.top + 'px';
    if (Math.abs(topDelta) >= 1) frames['top'] = [before.top - after.top + 'px', '0px'];
    /* 浮动态的 z-index 在 original() 里被清成 auto，dock 回到文档流后
       变成中间区的前一个兄弟节点——同层级、后出现的 center 画在上面，
       于是滑回去的整段路上都被内容页盖住（实测 56 帧里 18 帧）。
       临时层级与浮动态的 z-10 对齐，否则编辑区内的面包屑（5）、
       分隔条（6）和编辑工具条（7）仍会盖住滑回中的 dock。 */
    el.style.zIndex = '10';
  }

  const shadow = !empty && before.boxShadow !== after.boxShadow ? [before.boxShadow, after.boxShadow] : null;
  const keys = Object.keys(frames);
  const restore = (): void => {
    el.classList.remove('layout__dock--pinning');
    el.style.transition = transition;
    if (toFixed) el.style.removeProperty('top');
    if (toStatic) {
      el.style.removeProperty('position');
      el.style.removeProperty('left');
      el.style.removeProperty('top');
      el.style.removeProperty('z-index');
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
  shown: boolean,
  original: () => void,
  snapshot?: DockSnapshot
): void {
  // 宿主打开弹窗也会对三个 dock 调用 hideDock。浮动态只读内联值，避免无效调用触发布局。
  const beforeInline = el.style.opacity;
  const interrupted = el.classList.contains('layout--float') && running.has(el) ? getComputedStyle(el) : null;
  const fromTranslate = interrupted?.translate;
  const fromOpacity = interrupted?.opacity;
  const sizingProperty = el.classList.contains('layout--float') ? null : sizeProperty(position);
  const beforeInlineSize = snapshot ? snapshot.size : sizingProperty ? el.style[sizingProperty] : '';
  const beforeTabPad = sizingProperty ? currentTabPad(el, position) : 0;
  const panelsBefore = shown ? [] : (snapshot?.panels ?? visiblePanels(el));
  /* 收起要在 original() 改内联宽度之前量：改完侧窗就塌成 0，量到的是 0。
     打开反过来，此时面板还藏在 fn__none 里量不到，用宿主刚写的目标宽度。 */
  const panelSizes = new Map<HTMLElement, number>();
  if (sizingProperty && !shown) {
    for (const panel of panelsBefore) {
      if (panel.isConnected) panelSizes.set(panel, panel.getBoundingClientRect()[sizingProperty]);
    }
  }
  original();
  /* 宿主的守卫会让它在很多情况下直接 return（没打开的页签、弹层已开、已在目标态）。
     固定态开合改的是内联 width/height，opacity 全程不变，所以尺寸变了也算它做了事。 */
  const opacityChanged = el.style.opacity !== beforeInline;
  const sizeChanged = sizingProperty ? el.style[sizingProperty] !== beforeInlineSize : false;
  if (!opacityChanged && !sizeChanged) return;
  /* 已经在目标可见度时不要补间：固定/浮动切换会顺带触发一次 showDock，
     面板本来就可见，再从 0 淡入就是一次没来由的闪烁。
     只看 opacity：固定态开合不改 opacity，那条路径要走到尺寸补间。 */
  if (opacityChanged && shown === (beforeInline !== '0')) {
    stopDock(el);
    el.style.pointerEvents = shown ? '' : 'none';
    return;
  }
  if (el.classList.contains('layout--float')) syncRail(position);

  /* 反向时内联尺寸是上次的目标值，取消动画前才能读到当前画面上的尺寸。 */
  const previous = running.get(el)?.main;
  const interruptedSize =
    sizingProperty &&
    sizeChanged &&
    previous?.playState === 'running' &&
    el.classList.contains('layout__dock--resizing')
      ? Number.parseFloat(getComputedStyle(el)[sizingProperty])
      : null;
  stopDock(el);
  /* 固定态开合时面板内容都比侧窗宽，列表会在底部闪横向滚动条；整段尺寸动画期间裁掉。 */
  el.classList.toggle('layout__dock--resizing', sizingProperty !== null);
  el.style.pointerEvents = shown ? '' : 'none';
  /* 宿主 .layout--float 自带 opacity 过渡，会和这里的动画抢：动画结束时 cancel
     回落到内联值，CSS 过渡还在半路，观感上是一帧回吐。只在动画期间关掉它，
     结束后恢复，别动 dock 上其他的过渡（固定态的开合宽度动画就靠 transition）。 */
  const transition = el.style.transition;
  el.style.transition = 'none';

  /* 固定态只补尺寸，不做淡入淡出：面板是被压窄收起来的，不是"消失"，
     中途变透明反而不像收起。浮动才是飞出屏幕，那才需要配淡出。
     收起态不写进内联：动画结束 cancel 后 translate 回落到 0，但那时 opacity
     已经是 0，跳回看不见。这样固定/浮动切换就不用额外清位移。 */
  const offset = el.classList.contains('layout--float') ? slideOffset(position) : '';
  const fade = el.classList.contains('layout--float');

  const timing = dockTiming(el, fade ? (shown ? 'enter' : 'exit') : 'resize');
  const sizeFrames: Keyframe[] | null = (() => {
    if (!sizingProperty) return null;
    const before = Number.parseFloat(beforeInlineSize) || 0;
    const current = interruptedSize ?? before;
    const target = Number.parseFloat(el.style[sizingProperty]) || 0;
    if (Math.abs(target - before) < 1) return null;
    /* CSS 反向过渡按剩余距离缩短时长，宽度与页签让位也要一起缩短。 */
    if (interruptedSize !== null) {
      timing.duration *= Math.min(1, Math.abs(target - current) / Math.abs(target - before));
    }
    return [{ [sizingProperty]: current + 'px' }, { [sizingProperty]: target + 'px' }];
  })();

  // 显隐的终点由 shown 决定，尺寸始终从当前值到宿主写入的目标。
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
    const targetSize = Number.parseFloat(el.style[sizingProperty]) || 0;
    /* 打开时面板还带着 fn__none（宿主稍后才摘），visiblePanels 会一个都取不到；
       直接按 class 取，尺寸写在 display:none 的元素上不产生副作用。 */
    const panels = shown
      ? (Array.from(el.children) as HTMLElement[]).filter((c) => c.classList.contains('fn__flex-1'))
      : panelsBefore;
    const size = shown ? targetSize : Math.max(0, ...panels.map((panel) => panelSizes.get(panel) ?? 0));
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
  const tabAnim = sizingProperty ? animateTabPad(el, position, timing, beforeTabPad) : null;

  /* 固定态宿主写的是 opacity: 0，但面板宽度收完就看不见了，不需要它。
     直接清掉内联值，让面板保持不透明直到宽度归零。 */
  if (!fade) el.style.opacity = '';

  track(el, [anim, sizeAnim, tabAnim, fadeAnim], () => {
    el.classList.remove('layout__dock--resizing');
    el.style.transition = transition;
    for (const panel of frozenPanels) panel.classList.remove('layout__dock-panel--kept');
    delete el.dataset.tsDockFreeze;
    el.style.removeProperty('--ts-dock-panel-size');
  });
}
