import { insertStyle, toDisposable } from '../lifecycle';
import type { DisposableStore } from '../lifecycle';
import type { ThemeFeature } from './types';
import dockAnimCss from './dock-anim.scss?inline';

/**
 * 停靠栏固定/浮动过渡与浮动态显隐。
 *
 * 内置功能，必须在任何主题、任何风格下都成立：插件只用宿主的 --b3-* 与自身
 * 常量，不读主题的 --rc-*。尺寸/阴影/圆角在切换瞬间读实际计算值再补间，
 * 所以主题换成什么外观都能跟着动。
 *
 * 显隐的判定（hover、菜单、弹层、延迟、focus）仍全部在宿主里，插件只在
 * 宿主决定好之后把「硬跳变」换成动画，不自己维护可见性状态。
 */

/**
 * 动画时长与曲线的兜底值。实际值优先读元素上的 --ts-dock-duration /
 * --ts-dock-easing：主题可以声明这两个变量换成自己的 M3 曲线，插件不读任何
 * --rc-*。变量不存在时用这里，所以换个主题也照样有动画。
 */
const DURATION = 200;
const EASING = 'cubic-bezier(0.2, 0, 0, 1)';
const STYLE_ID = 'theme-settings-dock-anim';

/** 把 CSS 时间值（"200ms" / "0.2s"）转成毫秒。 */
function parseDuration(raw: string, fallback: number): number {
  const value = raw.trim();
  if (!value) return fallback;
  const num = Number.parseFloat(value);
  if (!Number.isFinite(num) || num <= 0) return fallback;
  return value.endsWith('ms') ? num : num * 1000;
}

/** 读元素上的时序变量。主题侧改这两个变量就能换曲线和时长。 */
function timingOf(el: HTMLElement): { duration: number; easing: string } {
  const cs = getComputedStyle(el);
  return {
    duration: parseDuration(cs.getPropertyValue('--ts-dock-duration'), DURATION),
    easing: cs.getPropertyValue('--ts-dock-easing').trim() || EASING,
  };
}

/** 固定/浮动切换时补间的属性。top 单独处理，因为定位模型会变。 */
const PIN_PROPERTIES = ['width', 'height', 'boxShadow', 'borderRadius'] as const;

interface DockLike {
  layout?: { element?: HTMLElement };
  togglePin?: (() => void) & { __themeDockPatched?: boolean };
  showDock?: ((force?: boolean) => void) & { __themeDockPatched?: boolean };
  hideDock?: ((force?: boolean) => void) & { __themeDockPatched?: boolean };
  togglePanel?: ((type?: string, keep?: boolean) => void) & { __themeDockPatched?: boolean };
  toggleModel?: ((type?: string, ...rest: unknown[]) => void) & { __themeDockPatched?: boolean };
}

/*
 * 点击侧窗图标走的是 togglePanel：它在内部先把内联 width/height 改成目标值，
 * 再调 showDock/hideDock。那两个补丁读到的「切换前尺寸」因此已经是新值，
 * 尺寸补间永远判定为没变化。这里在 togglePanel 之前抢一份快照。
 */
let pendingSize: { el: HTMLElement; property: 'width' | 'height'; value: string } | null = null;

function takePendingSize(el: HTMLElement): string | null {
  if (!pendingSize || pendingSize.el !== el) return null;
  const value = pendingSize.value;
  pendingSize = null;
  return value;
}

interface Snapshot {
  top: number;
  position: string;
  width: string;
  height: string;
  boxShadow: string;
  borderRadius: string;
}

function snapshot(el: HTMLElement): Snapshot {
  const cs = getComputedStyle(el);
  return {
    top: el.getBoundingClientRect().top,
    position: cs.position,
    width: cs.width,
    height: cs.height,
    boxShadow: cs.boxShadow,
    borderRadius: cs.borderRadius,
  };
}

/**
 * 固定态是 static、浮动态是 fixed，top 的基准不同，纯 CSS 无法跨定位模型插值，
 * 只能用 WAAPI 补这段差值；其余属性一并放进同一组关键帧，保证同步。
 */
function animatePin(dock: DockLike, original: () => void): void {
  const el = dock.layout?.element;
  if (!el) {
    original();
    return;
  }

  syncRail((dock as DockLike & { position?: string }).position ?? 'Left');
  running.get(el)?.cancel();
  el.style.removeProperty('pointer-events');
  const before = snapshot(el);
  const center = centerOf(el);
  const beforeCenter = center?.getBoundingClientRect();
  /* 页签容器的 padding 由宿主按 #drag 位置算，切换时只算一次、不跟着中间区动。
     快照前后值，下面和中间区一起补间。 */
  const tabHost = tabHostOf(center);
  const beforeTabPad = tabHost ? Number.parseFloat(getComputedStyle(tabHost).paddingLeft) || 0 : 0;
  /* 固定态会命中宿主 .layout__dockl 的 width/margin 过渡，那条过渡和下面的 WAAPI
     抢同一批属性，起始帧会先跳一下。切换期间临时关掉，动画结束再恢复。 */
  lockTransition(el);
  original();
  const after = snapshot(el);

  const toStatic = after.position !== 'fixed' && before.position === 'fixed';
  const toFixed = after.position === 'fixed' && before.position !== 'fixed';

  if (center && beforeCenter) {
    centerRunning.get(center)?.cancel();
    animateCenter(center, beforeCenter, center.getBoundingClientRect(), timingOf(el));
  }

  /* 宿主的 padding 是内联值，切换瞬间就跳到了终值。这里从切换前的值补回它：
     动画期间内联值先按旧值钉住，结束后再放开，宿主后续重算才有意义。 */
  let tabAnim: Animation | null = null;
  /* 两个方向都补：宿主在切换瞬间一次性写死新值（转浮动写 144、转固定写 0），
     中间区位置却由 WAAPI 慢慢走，不补的话页签条会先一步跳到位。 */
  if (tabHost) {
    /* 目标值只能从内联值推：宿主刚写的就是它，计算值要等下一帧才更新。
       清空内联 = 目标 0，否则按内联的 px 数走。 */
    const afterTabPad = Number.parseFloat(tabHost.style.paddingLeft) || 0;
    if (Math.abs(afterTabPad - beforeTabPad) >= 1) {
      tabAnim = tabHost.animate(
        [{ paddingLeft: beforeTabPad + 'px' }, { paddingLeft: afterTabPad + 'px' }],
        timingOf(el)
      );
      /* 结束时只 cancel：fill 会停在最后一帧，撤掉即回到宿主写的内联值。
         不能再写一次内联——宿主原本清空表示 0，写成 "0px" 会让它下次重算
         误判成已有值。 */
      tabAnim.onfinish = () => tabAnim?.cancel();
    }
  }

  const frames: Record<string, [string, string]> = {};
  for (const property of PIN_PROPERTIES) {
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
       补一个临时层级，动画结束由 restore() 撤掉。 */
    el.style.zIndex = '1';
  }

  const keys = Object.keys(frames);
  const restore = (): void => {
    tabAnim?.cancel();
    unlockTransition(el);
    if (toFixed) el.style.removeProperty('top');
    if (toStatic) {
      el.style.removeProperty('position');
      el.style.removeProperty('left');
      el.style.removeProperty('top');
      el.style.removeProperty('z-index');
    }
  };

  if (!keys.length) {
    restore();
    return;
  }

  const from: Record<string, string> = {};
  const to: Record<string, string> = {};
  for (const key of keys) {
    from[key] = frames[key]![0];
    to[key] = frames[key]![1];
  }

  const anim = el.animate([from, to], timingOf(el));
  anim.onfinish = () => {
    anim.cancel();
    restore();
  };
}

/* 固定/浮动切换时，停靠栏让出的那块空间由中间区补上，宿主是硬跳变
   （它只给停靠栏自己加了 width 过渡）。这里按切换前后中间区的实际位移补一段
   margin 动画：中间区宽度随 flex 重新分配，是真实的布局过渡，不是位移假象。 */
const centerRunning = new WeakMap<HTMLElement, Animation>();

/**
 * 顶栏页签条的容器：宿主给它写内联 padding 来把页签条推出 #drag 拖动区。
 *
 * 只在固定/浮动切换时用得上——那时宿主只算一次 padding，而中间区位置由下面的
 * WAAPI 动画驱动，两者对不上，页签条会先一步跳到新位置。开合侧窗时宿主自己
 * 逐帧重算，不需要这里补。
 */
function tabHostOf(center: HTMLElement | null): HTMLElement | null {
  const bar = center?.querySelector<HTMLElement>('.layout-tab-bar:not(.layout-tab-bar--readonly)');
  return bar?.parentElement ?? null;
}

/** 停靠栏所在布局里的中间区。分屏下每块布局各有一个，不能全局取第一个。 */
function centerOf(el: HTMLElement): HTMLElement | null {
  return el.closest('.layout')?.querySelector<HTMLElement>('.layout__center') ?? null;
}

/**
 * 中间区补间。
 *
 * 只补被停靠栏挤动的那一侧：左栏动 left、右栏动 right、底栏动 bottom。
 * 三个方向同时动的情况不存在（一次只切一个栏），按差值正负挑一个即可。
 */
function animateCenter(
  center: HTMLElement,
  before: DOMRect,
  after: DOMRect,
  timing: { duration: number; easing: string }
): void {
  /* 三个方向都可能动，但一次只切一个栏。按绝对值挑出真正变了的那个：
     转浮动时该侧边沿向外扩，转固定时向内缩，两种符号都要能补。 */
  const cs = getComputedStyle(center);
  const candidates = [
    {
      property: 'marginLeft' as const,
      delta: Math.round(before.left - after.left),
      base: Number.parseFloat(cs.marginLeft) || 0,
    },
    {
      property: 'marginRight' as const,
      delta: Math.round(after.right - before.right),
      base: Number.parseFloat(cs.marginRight) || 0,
    },
    {
      property: 'marginBottom' as const,
      delta: Math.round(after.bottom - before.bottom),
      base: Number.parseFloat(cs.marginBottom) || 0,
    },
  ];
  const picked = candidates.reduce((a, b) => (Math.abs(b.delta) > Math.abs(a.delta) ? b : a));
  if (Math.abs(picked.delta) < 1) return;
  const { property, delta, base } = picked;

  const anim = center.animate([{ [property]: `${base + delta}px` }, { [property]: `${base}px` }], timing);
  centerRunning.set(center, anim);
  anim.onfinish = () => {
    if (centerRunning.get(center) === anim) centerRunning.delete(center);
    anim.cancel();
  };
}

/**
 * 动画期间临时关掉元素上的 transition，结束后恢复。
 *
 * 不能就地存一份 savedTransition：动画随时会被下一次显隐取消，cancel 不触发
 * onfinish，那份局部变量就丢了，transition 会永久停在 none——固定态的开合宽度
 * 动画靠的就是宿主的 transition。用 WeakMap 记原值，取消路径也能恢复。
 */
const lockedTransitions = new WeakMap<HTMLElement, string>();

function lockTransition(el: HTMLElement): void {
  if (lockedTransitions.has(el)) return;
  lockedTransitions.set(el, el.style.transition);
  el.style.transition = 'none';
}

function unlockTransition(el: HTMLElement): void {
  const saved = lockedTransitions.get(el);
  if (saved === undefined) return;
  lockedTransitions.delete(el);
  el.style.transition = saved;
}

/** 固定态开合时该补间哪个尺寸属性。底栏用 height，左右栏用 width。 */
function sizeProperty(position: string): 'width' | 'height' {
  return position === 'Bottom' ? 'height' : 'width';
}

const RAIL_VARS = { Left: '--ts-dock-rail-left', Right: '--ts-dock-rail-right' } as const;

function railWidth(position: string): number {
  const id = position === 'Right' ? 'dockRight' : 'dockLeft';
  return document.getElementById(id)?.clientWidth ?? 42;
}

/** 浮动态贴图标条停靠，位置写在 CSS 变量里，主题改了 dock 宽度也不用改插件。 */
function syncRail(position: string): void {
  if (position === 'Bottom') return;
  const width = railWidth(position);
  if (width > 0) document.documentElement.style.setProperty(RAIL_VARS[position as 'Left' | 'Right'], width + 'px');
}

/**
 * 收起态的位移：面板静止时贴着图标条，退一个图标条宽度正好缩到窗口边缘。
 *
 * 只动左右两侧。底栏宿主的 transform 没被压掉，它自己就带 CSS 过渡，
 * 再叠一层 translate 会打架。
 */
function slideOffset(position: string): string | null {
  if (position === 'Bottom') return null;
  const width = railWidth(position);
  return position === 'Right' ? `${width}px 0` : `-${width}px 0`;
}

/* 快速来回 hover 会叠多条动画在 opacity 上。后启动的虽然胜出，但旧动画 finish 后
   cancel 会瞬间回吐一帧，所以启动前先停掉旧的。 */
const running = new WeakMap<HTMLElement, Animation>();

/**
 * 浮动态显隐只做透明度，不做位移。
 *
 * 宿主的 hideDock 靠内联 translateX 把面板甩出屏幕，那条已被样式表压掉，
 * 所以收起后必须 pointer-events: none，否则透明面板仍会盖住编辑区。
 *
 * 是否该显隐仍由宿主判定（hover、菜单、弹层、focus、全屏都在 showDock/hideDock
 * 里），插件不维护可见性状态，只把硬跳变换成淡入淡出。
 */
function animateVisibility(el: HTMLElement, position: string, shown: boolean, original: () => void): void {
  /* 全程只读内联值，不碰 getComputedStyle / clientWidth：宿主每次开弹窗都会对三个
     dock 各调一次 hideDock，这里一旦有强制布局或样式重算，就会压在弹窗的入场
     动画开头，看起来是卡一下。内联 opacity 就是宿主写的可见性状态，足够判断。 */
  const beforeInline = el.style.opacity;
  /* 尺寸也读内联：打开前是 "0px"（宿主上次收起时写的），关闭前是 "423px"。
     读它不触发强制布局，正好满足这条路径"不碰 getComputedStyle"的约束。 */
  const sizingProperty = el.classList.contains('layout--float') ? null : sizeProperty(position);
  /* togglePanel 已经把内联值改掉了，优先用它在之前抢的快照。 */
  const pending = sizingProperty ? takePendingSize(el) : null;
  const beforeInlineSize = pending ?? (sizingProperty ? el.style[sizingProperty] : '');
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
    el.style.pointerEvents = shown ? '' : 'none';
    return;
  }
  if (el.classList.contains('layout--float')) syncRail(position);

  running.get(el)?.cancel();
  unlockTransition(el);
  el.style.pointerEvents = shown ? '' : 'none';
  /* 宿主 .layout--float 自带 opacity 过渡，会和这里的动画抢：动画结束时 cancel
     回落到内联值，CSS 过渡还在半路，观感上是一帧回吐。只在动画期间关掉它，
     结束后恢复，别动 dock 上其他的过渡（固定态的开合宽度动画就靠 transition）。 */
  lockTransition(el);

  /* 固定态只补尺寸，不做淡入淡出：面板是被压窄收起来的，不是"消失"，
     中途变透明反而不像收起。浮动才是飞出屏幕，那才需要配淡出。
     收起态不写进内联：动画结束 cancel 后 translate 回落到 0，但那时 opacity
     已经是 0，跳回看不见。这样固定/浮动切换就不用额外清位移。 */
  const offset = el.classList.contains('layout--float') ? slideOffset(position) : '';
  const fade = !!offset || el.classList.contains('layout--float');

  /* 固定态开合的宽度过渡由宿主 .layout__dockl 写死 80ms，主题改不了。这里把它
     也并进同一条动画：只认 width/height，不认 margin——宿主的 margin 过渡和
     flex 分配绑在一起，接管了反而会和中间区的补间打架。
     浮动态没有这条宽度过渡（宿主靠 transform 移出屏幕），不需要补。 */
  /* 尺寸单独一组关键帧：它的方向由「切换前 → 切换后」决定，和 shown 无关。
     塞进上面的 from/to 会被 [to, from] 反转——关闭时宽度会从 0 长回满宽。 */
  const sizeFrames: Keyframe[] | null = (() => {
    if (!sizingProperty) return null;
    const current = Number.parseFloat(beforeInlineSize) || 0;
    const target = Number.parseFloat(el.style[sizingProperty]) || 0;
    if (Math.abs(target - current) < 1) return null;
    return [{ [sizingProperty]: current + 'px' }, { [sizingProperty]: target + 'px' }];
  })();

  /* 显隐（translate/opacity）和尺寸是两条独立的时间线，方向语义不同，不能合并：
     opacity 的 to 是「可见」，关闭要反过来走；width 的终点永远是宿主写的目标值。 */
  /* 固定态没有显隐动画，只留尺寸那条；浮动态两条都跑。 */
  const from: Keyframe = offset ? { translate: offset, opacity: 0 } : { opacity: 0 };
  const to: Keyframe = offset ? { translate: '0 0', opacity: 1 } : { opacity: 1 };
  const anim = fade ? el.animate(shown ? [from, to] : [to, from], timingOf(el)) : null;
  const sizeAnim = sizeFrames ? el.animate(sizeFrames, timingOf(el)) : null;

  /* 固定态宿主写的是 opacity: 0，但面板宽度收完就看不见了，不需要它。
     直接清掉内联值，让面板保持不透明直到宽度归零。 */
  if (!fade) el.style.opacity = '';

  const running_ = anim ?? sizeAnim;
  if (!running_) {
    unlockTransition(el);
    return;
  }
  running.set(el, running_);
  const finish = (): void => {
    if (running.get(el) === running_) running.delete(el);
    anim?.cancel();
    sizeAnim?.cancel();
    unlockTransition(el);
  };
  if (anim) anim.onfinish = finish;
  else if (sizeAnim) sizeAnim.onfinish = finish;
}

/**
 * 宿主把「已收起」只表达成 opacity: 0 + 内联 translateX 屏幕外，后者被样式表的
 * !important 压掉后，透明面板会停在图标条旁边挡住编辑区。加载和每次交互前按
 * 当前状态补一次。
 */
function syncHiddenState(el: HTMLElement, position: string): void {
  /* 只在值真的不对时才写 style：这是 pointerdown 的热路径，每次点任何东西都会跑，
     无谓的样式写入会让随后打开的弹窗多付一次样式重算。 */
  if (!el.classList.contains('layout--float')) {
    if (el.style.pointerEvents) el.style.removeProperty('pointer-events');
    return;
  }
  const next = el.style.opacity === '0' ? 'none' : '';
  if (el.style.pointerEvents !== next) el.style.pointerEvents = next;
  syncRail(position);
}

function patchDock(dock: DockLike | null | undefined, disposables: DisposableStore): void {
  if (!dock || !dock.layout?.element) return;
  const el = dock.layout.element;

  if (typeof dock.togglePin === 'function' && !dock.togglePin.__themeDockPatched) {
    const original = dock.togglePin;
    const patched = function (this: DockLike): void {
      animatePin(this, original.bind(this));
    };
    patched.__themeDockPatched = true;
    dock.togglePin = patched;
    disposables.add(
      toDisposable(() => {
        if (dock.togglePin === patched) dock.togglePin = original;
      })
    );
  }

  /* 点击图标实际走 toggleModel，它内部再调 showDock。宽度在 toggleModel 里就
     改好了，所以快照必须打在这一层。 */
  if (typeof dock.toggleModel === 'function' && !dock.toggleModel.__themeDockPatched) {
    const original = dock.toggleModel;
    const patched = function (this: DockLike, ...args: [string?, ...unknown[]]): void {
      const position = (this as DockLike & { position?: string }).position ?? 'Left';
      if (!el.classList.contains('layout--float')) {
        const property = sizeProperty(position);
        pendingSize = { el, property, value: el.style[property] };
      }
      original.apply(this, args);
    };
    patched.__themeDockPatched = true;
    dock.toggleModel = patched;
    disposables.add(
      toDisposable(() => {
        if (dock.toggleModel === patched) dock.toggleModel = original;
      })
    );
  }

  if (typeof dock.togglePanel === 'function' && !dock.togglePanel.__themeDockPatched) {
    const original = dock.togglePanel;
    const patched = function (this: DockLike, ...args: [string?, boolean?]): void {
      const position = (this as DockLike & { position?: string }).position ?? 'Left';
      if (!el.classList.contains('layout--float')) {
        const property = sizeProperty(position);
        pendingSize = { el, property, value: el.style[property] };
      }
      original.apply(this, args);
    };
    patched.__themeDockPatched = true;
    dock.togglePanel = patched;
    disposables.add(
      toDisposable(() => {
        if (dock.togglePanel === patched) dock.togglePanel = original;
      })
    );
  }

  for (const name of ['showDock', 'hideDock'] as const) {
    const original = dock[name];
    if (typeof original !== 'function' || original.__themeDockPatched) continue;
    const patched = function (this: DockLike, force?: boolean): void {
      const position = (this as DockLike & { position?: string }).position ?? 'Left';
      animateVisibility(el, position, name === 'showDock', () => original.call(this, force));
    };
    patched.__themeDockPatched = true;
    dock[name] = patched;
    disposables.add(
      toDisposable(() => {
        if (dock[name] === patched) dock[name] = original;
      })
    );
  }
}

function docks(): Array<[string, DockLike | undefined]> {
  const layout = (window as unknown as { siyuan?: { layout?: Record<string, DockLike> } }).siyuan?.layout;
  if (!layout) return [];
  return [
    ['Left', layout.leftDock],
    ['Right', layout.rightDock],
    ['Bottom', layout.bottomDock],
  ];
}

function syncAllHidden(): void {
  for (const [position, dock] of docks()) {
    const el = dock?.layout?.element;
    if (el) syncHiddenState(el, position);
  }
}

function patchAll(disposables: DisposableStore): void {
  for (const [, dock] of docks()) patchDock(dock, disposables);
}

export const dockAnimFeature: ThemeFeature = {
  id: 'dock-anim',
  title: { default: 'Dock pin transition', 'zh-CN': '停靠栏固定/浮动过渡' },
  mount({ disposables }) {
    /* 主题侧用 opt:dock-anim:on: / m3-dock-anim-only 覆盖外观，条件是
     * data-ts-dock-anim="on"。由 feature 写：设置项只管 when 的挂载判断，
     * 默认值不写属性，否则「默认开」反而命中不到主题的默认分支。 */
    document.documentElement.setAttribute('data-ts-dock-anim', 'on');
    disposables.add(toDisposable(() => document.documentElement.removeAttribute('data-ts-dock-anim')));
    disposables.add(insertStyle(STYLE_ID, dockAnimCss));
    patchAll(disposables);
    /* dock 实例在布局重建后会换新，重新补 patch；顺带按当前状态补收起位移。
       这一步挂在 pointerdown 上，所以先比一次元素身份，没换就直接返回——
       每次点击都跑一遍 patchAll + syncAllHidden 是白给的开销。 */
    let patched: Array<HTMLElement | null> = [];
    const retry = (): void => {
      const current = docks().map(([, dock]) => dock?.layout?.element ?? null);
      if (current.length === patched.length && current.every((el, i) => el === patched[i])) return;
      patched = current;
      patchAll(disposables);
      syncAllHidden();
    };
    retry();
    document.addEventListener('pointerdown', retry, { capture: true, passive: true });
    disposables.add(toDisposable(() => document.removeEventListener('pointerdown', retry, { capture: true })));
  },
};
