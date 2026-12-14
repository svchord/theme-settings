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
 * 动画时长与曲线的兜底值。实际值优先读元素上的 --ts-layout-duration /
 * --ts-layout-easing：主题可以声明这两个变量换成自己的 M3 曲线，插件不读任何
 * --rc-*。变量不存在时用这里，所以换个主题也照样有动画。
 */
const DURATION = 200;
const EASING = 'cubic-bezier(0.2, 0, 0, 1)';
const STYLE_ID = 'theme-settings-dock-anim';

/**
 * 侧窗开合的三档时序（M3 的 suggested easing/duration pairs）：
 * - resize：固定态开合是屏幕内的宽度补间，起止都在视口内 → Standard 300ms；
 * - enter：浮动态从屏幕边缘飞回 → Emphasized decelerate 400ms；
 * - exit：浮动态飞出屏幕 → Emphasized accelerate 200ms。
 * 固定态跟随布局时序，只有浮动态优先使用单独的进出场时序。
 */
const DOCK_FALLBACK = {
  resize: { duration: 300, easing: 'cubic-bezier(0.2, 0, 0, 1)' },
  enter: { duration: 400, easing: 'cubic-bezier(0.05, 0.7, 0.1, 1)' },
  exit: { duration: 200, easing: 'cubic-bezier(0.3, 0, 0.8, 0.15)' },
} as const;
type DockMode = keyof typeof DOCK_FALLBACK;

/** 把 CSS 时间值（"200ms" / "0.2s"）转成毫秒。 */
function parseDuration(raw: string, fallback: number): number {
  const value = raw.trim();
  if (!value) return fallback;
  const num = Number.parseFloat(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return value.endsWith('ms') ? num : num * 1000;
}

/** 读元素上的时序变量。主题侧改这两个变量就能换曲线和时长。 */
function timingOf(el: HTMLElement): { duration: number; easing: string } {
  const cs = getComputedStyle(el);
  return {
    duration: parseDuration(cs.getPropertyValue('--ts-layout-duration'), DURATION),
    easing: cs.getPropertyValue('--ts-layout-easing').trim() || EASING,
  };
}

/** 固定态和内容页的圆角共用 --ts-layout-*，旧主题只声明 --ts-dock-resize-* 时仍可用。 */
function dockTiming(el: HTMLElement, mode: DockMode): { duration: number; easing: string } {
  const cs = getComputedStyle(el);
  const fallback = DOCK_FALLBACK[mode];
  const dock = '--ts-dock-' + mode;
  const [first, second] = mode === 'resize' ? ['--ts-layout', dock] : [dock, '--ts-layout'];
  const read = (prop: string) => cs.getPropertyValue(first + prop).trim() || cs.getPropertyValue(second + prop).trim();
  return {
    duration: parseDuration(read('-duration'), fallback.duration),
    easing: read('-easing') || fallback.easing,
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
  applyFloatingState?: ((...args: unknown[]) => void) & { __themeDockPatched?: boolean };
  hasActive?: () => boolean;
}

/*
 * 一次 dock 交互（pointerdown → toggleModel → showDock/hideDock）只取一份快照：
 * 切换前的内联尺寸和还开着的面板。宿主在 toggleModel 里会先把内联 width 改掉、
 * 把面板打成 fn__none，晚一步读就拿不到原状态。
 */
interface DockSnapshot {
  size: string;
  panels: HTMLElement[];
}

const dockSnapshots = new WeakMap<HTMLElement, DockSnapshot>();

function rememberDock(el: HTMLElement, property: 'width' | 'height'): void {
  dockSnapshots.set(el, { size: el.style[property], panels: visiblePanels(el) });
}

function takeDockSnapshot(el: HTMLElement): DockSnapshot | undefined {
  const snapshot = dockSnapshots.get(el);
  dockSnapshots.delete(el);
  return snapshot;
}

function visiblePanels(el: HTMLElement): HTMLElement[] {
  return (Array.from(el.children) as HTMLElement[]).filter(
    (child) => child.classList.contains('fn__flex-1') && !child.classList.contains('fn__none')
  );
}

/**
 * 页签容器该有的内联 padding。
 *
 * 宿主按 #drag 的位置算这个值，把页签条推出拖动区。它在侧窗收完后 ~300ms 才写一次，
 * 太晚，而且没有过渡——看到的就是"页面已经收好了，页签条才啪地跳过去"。
 *
 * 这里按几何关系直接算：padding = max(0, dragLeft - hostLeft)，
 * hostLeft 是侧窗到位后页签容器的左边缘 = 布局左缘 + (侧窗宽 + 接缝宽)。
 * 侧窗宽度读内联值（宿主刚写好的目标宽度），接缝宽度读计算值——它 display:none
 * 时仍返回声明的 2px，正是我们需要的那份。
 */
function targetTabPad(
  dockEl: HTMLElement,
  position: string,
  finalSize: number
): { slot: TabPadSlot; value: number } | null {
  const layoutEl = dockEl.closest('.layout');
  const host = tabPadHost(dockEl, position);
  const drag = document.getElementById('drag');
  if (!layoutEl || !host || !drag) return null;
  /* 宿主算这个 padding 还有一条前置条件：页签条必须贴着窗口顶边（ee.top <= 0），
     也就是「顶栏融合」开着、工具栏收进标题栏的情况。工具栏可见时页签条在它下面
     （top 约等于工具栏高度），#drag 盖不到，padding 必须是 0。 */
  if (host.getBoundingClientRect().top > 0) return null;
  const slot = tabPadSlot(host, position);
  if (!slot) return null;
  const layoutRect = layoutEl.getBoundingClientRect();
  const dragRect = drag.getBoundingClientRect();
  const resizer = position === 'Right' ? dockEl.previousElementSibling : dockEl.nextElementSibling;
  const seam = resizer ? Number.parseFloat(getComputedStyle(resizer).width) || 0 : 0;
  const inset = finalSize > 0 ? finalSize + seam : 0;
  if (position === 'Right') {
    const hostRight = layoutRect.right - inset;
    return { slot, value: Math.max(0, Math.round(hostRight - dragRect.right)) };
  }
  const hostLeft = layoutRect.left + inset;
  return { slot, value: Math.max(0, Math.round(dragRect.left - hostLeft)) };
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
  const beforeTabPad = currentTabPad(el, (dock as DockLike & { position?: string }).position ?? 'Left');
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

  const tabAnim = animateTabPad(
    el,
    (dock as DockLike & { position?: string }).position ?? 'Left',
    timingOf(el),
    beforeTabPad
  );

  /* 空面板不补外观：0 宽度的盒子上补 box-shadow，看到的就只有一条阴影带——
     固定 → 浮动、浮动 → 固定两个方向都一样。尺寸和位置照补，它们本来就看不见。 */
  const empty = isEmptyDock(dock, el);
  const frames: Record<string, [string, string]> = {};
  for (const property of PIN_PROPERTIES) {
    if (empty && (property === 'boxShadow' || property === 'borderRadius')) continue;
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
    cancelIfRunning(tabAnim);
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
    /* 不 cancel：播完的动画 fill: none 已自动脱离效果栈，再取消只是多算一次样式。 */
    restore();
  };
}

/* 固定/浮动切换时，停靠栏让出的那块空间由中间区补上，宿主是硬跳变
   （它只给停靠栏自己加了 width 过渡）。这里按切换前后中间区的实际位移补一段
   margin 动画：中间区宽度随 flex 重新分配，是真实的布局过渡，不是位移假象。 */
const centerRunning = new WeakMap<HTMLElement, Animation>();

type TabPadProperty = 'paddingLeft' | 'paddingRight' | 'marginRight';

interface TabPadSlot {
  el: HTMLElement;
  property: TabPadProperty;
}

/**
 * 页签容器：横向分屏时每个分屏各有一条页签栏。
 *
 * 宿主只给**最左**那条写 padding-left、只给**最右**那条写 margin-right，
 * 所以按方向取首/末：Left 取第一条，Right 取最后一条。不分屏时是同一条。
 * 目标值仍按布局边沿算（layoutRect ± inset），不读实时 rect——切换过程中
 * 布局还在动，读到的会是中间态。
 */
function tabPadHost(dockEl: HTMLElement, position: string): HTMLElement | null {
  const center = dockEl.closest('.layout')?.querySelector<HTMLElement>('.layout__center');
  if (!center) return null;
  const hosts: HTMLElement[] = [];
  for (const bar of center.querySelectorAll<HTMLElement>(
    '.layout-tab-bar:not(.layout-tab-bar--readonly):not(.protyle *)'
  )) {
    const host = bar.parentElement;
    if (host && !hosts.includes(host)) hosts.push(host);
  }
  if (!hosts.length) return null;
  return position === 'Right' ? hosts[hosts.length - 1] : hosts[0];
}

/**
 * 右侧页签容器给停靠栏让位的落点。
 *
 * 宿主在 mac 上写 padding-right；Windows / Linux 走的是**最后一个子项的负
 * margin-right**（be.lastElementChild.style.marginRight = -ce），padding-right
 * 全程是 0。补错属性等于没补——动画播完，宿主 ~300ms 后再写 margin，页签条就跳一下。
 */
function tabPadSlot(host: HTMLElement, position: string): TabPadSlot | null {
  if (position !== 'Right') return { el: host, property: 'paddingLeft' };
  if (document.body.classList.contains('body--mac')) return { el: host, property: 'paddingRight' };
  const last = host.lastElementChild;
  return last instanceof HTMLElement ? { el: last, property: 'marginRight' } : null;
}

/** 内联样式用的 kebab 名（marginRight -> margin-right）。 */
function cssProperty(property: TabPadProperty): string {
  return property.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
}

/**
 * 只取消还在跑的动画。
 *
 * fill: none 的动画播完会自动脱离效果栈，这时再 cancel 只是多一次样式重算——
 * 固定/浮动切换结束那一下的卡顿就出在这里：cancel 让中心区和页签容器的
 * 整棵子树在动画最后一帧之后又算了一遍。
 */
function cancelIfRunning(...anims: Array<Animation | null | undefined>): void {
  for (const anim of anims) if (anim && anim.playState === 'running') anim.cancel();
}

/** 切换前读一次当前 padding，供 animateTabPad 当起点。 */
function currentTabPad(dockEl: HTMLElement, position: string): number {
  const host = tabPadHost(dockEl, position);
  const slot = host ? tabPadSlot(host, position) : null;
  return slot ? Number.parseFloat(getComputedStyle(slot.el)[slot.property]) || 0 : 0;
}

/**
 * 页签容器 padding 的唯一补间入口，固定/浮动切换和侧窗开合共用。
 *
 * 两处的 padding 变化本来就一样：转固定 = 144 → 0，转浮动 = 0 → 144，
 * 开侧窗 = 144 → 0，关侧窗 = 0 → 144。之前各写各的，观感才对不上。
 *
 * 目标值优先用宿主已经写好的内联值（转固定/浮动时它同步写好了），
 * 没有才回落到几何推算（开合侧窗时它要晚 ~300ms 才写）。
 */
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
  if (Math.abs(value - current) < 1) return null;

  const anim = target.slot.el.animate(
    [{ [target.slot.property]: current + 'px' }, { [target.slot.property]: value + 'px' }],
    timing
  );
  anim.onfinish = () => {
    /* 把终值钉住：宿主开合侧窗时要晚 ~300ms 才写，不写回内联的话
       动画播完回落到旧值，等于白补一次。0 按宿主的约定写成空串。 */
    if (value > 0) target.slot.el.style[target.slot.property] = value + 'px';
    else target.slot.el.style.removeProperty(cssProperty(target.slot.property));
  };
  return anim;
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
  /* 只从表里摘掉，不 cancel：动画已经播完，终值和内联值一致（base），
     默认 fill: none 播完就自动脱离效果栈，多调一次 cancel 只会额外触发
     一次中心区子树的样式重算——那就是动画结束那一下的卡顿。 */
  anim.onfinish = () => {
    if (centerRunning.get(center) === anim) centerRunning.delete(center);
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

/* 取消不会触发 onfinish，冻结时写的属性/class 就留在元素上了（快速连点、
   开合中途切固定/浮动都会走到这条路径）。单独存一份清理函数，新动画启动前先跑。 */
const dockCleanups = new WeakMap<HTMLElement, () => void>();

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
  /* 一次交互只读一份快照，尺寸和面板必须来自同一时刻。 */
  const snapshot = sizingProperty ? takeDockSnapshot(el) : undefined;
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
    el.style.pointerEvents = shown ? '' : 'none';
    return;
  }
  if (el.classList.contains('layout--float')) syncRail(position);

  /* 反向时内联尺寸是上次的目标值，取消动画前才能读到当前画面上的尺寸。 */
  const previous = running.get(el);
  const interruptedSize =
    sizingProperty &&
    sizeChanged &&
    previous?.playState === 'running' &&
    el.classList.contains('layout__dock--resizing')
      ? Number.parseFloat(getComputedStyle(el)[sizingProperty])
      : null;
  previous?.cancel();
  dockCleanups.get(el)?.();
  unlockTransition(el);
  /* 固定态开合时面板内容都比侧窗宽，列表会在底部闪横向滚动条；整段尺寸动画期间裁掉。 */
  el.classList.toggle('layout__dock--resizing', sizingProperty !== null);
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

  /* 显隐（translate/opacity）和尺寸是两条独立的时间线，方向语义不同，不能合并：
     opacity 的 to 是「可见」，关闭要反过来走；width 的终点永远是宿主写的目标值。 */
  /* 固定态没有显隐动画，只留尺寸那条；浮动态两条都跑。 */
  const from: Keyframe = offset ? { translate: offset, opacity: 0 } : { opacity: 0 };
  const to: Keyframe = offset ? { translate: '0 0', opacity: 1 } : { opacity: 1 };
  /* 固定态开合是屏幕内的宽度补间，浮动态才是进出屏幕：按 M3 分档，方向也分开
   * （进入 400 / 退出 200）。三条动画必须共用同一份时序，否则尺寸、位移、
   * 页签让位会在不同帧收尾。 */
  const anim = fade ? el.animate(shown ? [from, to] : [to, from], timing) : null;
  const sizeAnim = sizeFrames ? el.animate(sizeFrames, timing) : null;

  /* 收起时宿主在 original() 里就把面板打成 fn__none，补间期间侧窗只剩一条底色。
     把刚才还开着的面板留到动画结束再隐藏（class 由 --resizing 规则压住 display），
     让它在 overflow:hidden 的侧窗里随宽高被裁掉；否则收起就是一条空白带。 */
  /* 面板比不断变窄/变宽的侧窗更容易重排：不冻住的话，收起时列表每帧被挤窄、
     打开时每帧被撑宽，文字一直在换行。两个方向都把它钉在最终尺寸上，由侧窗的
     overflow:hidden 负责裁切，观感才是"内容不动、边在走"。 */
  const frozenPanels: HTMLElement[] = [];
  if (sizingProperty) {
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

  const running_ = anim ?? sizeAnim ?? tabAnim;
  const cleanup = (): void => {
    /* 被反向操作中断的页签动画不能在稍后写回旧目标。 */
    cancelIfRunning(tabAnim);
    for (const panel of frozenPanels) panel.classList.remove('layout__dock-panel--kept');
    delete el.dataset.tsDockFreeze;
    el.style.removeProperty('--ts-dock-panel-size');
  };
  if (!running_) {
    cleanup();
    if (sizingProperty !== null) {
      const first = (getComputedStyle(el).transitionDuration.split(',')[0] ?? '').trim();
      const duration = parseDuration(first, DURATION);
      window.setTimeout(() => el.classList.remove('layout__dock--resizing'), duration + 32);
    } else {
      el.classList.remove('layout__dock--resizing');
    }
    unlockTransition(el);
    return;
  }
  running.set(el, running_);
  dockCleanups.set(el, cleanup);
  running_.onfinish = () => {
    if (running.get(el) !== running_) return;
    running.delete(el);
    dockCleanups.delete(el);
    el.classList.remove('layout__dock--resizing');
    unlockTransition(el);
    cleanup();
  };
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

/**
 * 浮动态 + 没有打开的面板 = 宿主眼里的「已收起」。
 *
 * 宿主把收起只写在内联 translateX 上（移出屏幕），而插件用 `transform: none` 压掉了
 * 它；applyFloatingState 又会先清空内联 opacity，再调 hideDock(force)——后者不清 opacity。
 * 两者叠加，关着侧窗切「固定 → 浮动」会留下一个 opacity: 1 的空浮层：没有内容，
 * 只有一块浮在图标条旁边的底和阴影。
 *
 * 两个判据都要求「确实没有面板」才写，宁可漏隐藏也不要盖掉正在显示的浮层。
 */
function isEmptyDock(dock: DockLike, el: HTMLElement): boolean {
  const active =
    (typeof dock.hasActive === 'function' && dock.hasActive()) ||
    el.querySelector(':scope > .fn__flex-1:not(.fn__none)') !== null;
  return !active;
}

function hideIfEmpty(dock: DockLike, el: HTMLElement): void {
  if (!el.classList.contains('layout--float')) return;
  if (!isEmptyDock(dock, el)) return;
  if (el.style.opacity === '0' && el.style.pointerEvents === 'none') return;

  /* 宿主给 .layout--float 写了 opacity .3s 过渡：直接写 0 会先淡出 0.3s，空浮层连同
     阴影就是在这段时间里露出来的。这一笔必须即时落地。animatePin 那把锁靠不住——
     applyFloatingState 里的 hideDock 没有可补间的变化，animateVisibility 会顺手
     把锁释放掉。这里自己关过渡，再读一次计算值强制重算：不 flush 的话，恢复
     transition 时这个 0 会重新进过渡队列，等于没写。 */
  const saved = el.style.transition;
  el.style.transition = 'none';
  el.style.opacity = '0';
  el.style.pointerEvents = 'none';
  void getComputedStyle(el).opacity;
  el.style.transition = saved;
}

function patchDock(dock: DockLike | null | undefined, disposables: DisposableStore): void {
  if (!dock || !dock.layout?.element) return;
  const el = dock.layout.element;
  if (!(el as HTMLElement & { __themeDockPanelSnapshot?: boolean }).__themeDockPanelSnapshot) {
    (el as HTMLElement & { __themeDockPanelSnapshot?: boolean }).__themeDockPanelSnapshot = true;
    const property = sizeProperty((dock as DockLike & { position?: string }).position ?? 'Left');
    const remember = (): void => {
      if (property) rememberDock(el, property);
    };
    document.addEventListener('pointerdown', remember, { capture: true, passive: true });
    disposables.add(toDisposable(() => document.removeEventListener('pointerdown', remember, { capture: true })));
  }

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

  /* 固定/浮动切换的收尾：宿主在这一步重写可见性，浮动态收起后不会自己补 opacity。 */
  if (typeof dock.applyFloatingState === 'function' && !dock.applyFloatingState.__themeDockPatched) {
    const original = dock.applyFloatingState;
    const patched = function (this: DockLike, ...args: unknown[]): void {
      original.apply(this, args);
      hideIfEmpty(this, el);
    };
    patched.__themeDockPatched = true;
    dock.applyFloatingState = patched;
    disposables.add(
      toDisposable(() => {
        if (dock.applyFloatingState === patched) dock.applyFloatingState = original;
      })
    );
  }

  /* 点击图标实际走 toggleModel，它内部再调 showDock。宽度在 toggleModel 里就
     改好了，所以快照必须打在这一层。 */
  if (typeof dock.toggleModel === 'function' && !dock.toggleModel.__themeDockPatched) {
    const original = dock.toggleModel;
    const patched = function (this: DockLike, ...args: [string?, ...unknown[]]): void {
      const position = (this as DockLike & { position?: string }).position ?? 'Left';
      rememberDock(el, sizeProperty(position));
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
    /* 布局可能在挂载后才恢复，首次操作也可能是停靠栏快捷键。 */
    for (const event of ['pointerdown', 'keydown']) {
      document.addEventListener(event, retry, { capture: true, passive: true });
      disposables.add(toDisposable(() => document.removeEventListener(event, retry, { capture: true })));
    }
  },
};
