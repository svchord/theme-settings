/*
 * dock 的稳定快照。状态观察器在每轮 DOM 修改落定后比较 before/after 两份快照，
 * 过渡引擎只负责把差异播成动画，不再关心是谁调的宿主方法。
 *
 * size 保留内联原值（宿主把目标尺寸写在内联 width/height 上）；sizeValue 是
 * 用于补间与阈值判断的数值。renderedSize 是布局算出来的实际尺寸，宿主用 CSS
 * 控尺寸（内联为空）时作为回退。
 */
export interface CenterMargins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface DockSnapshot {
  size: string;
  sizeValue: number;
  renderedSize: number;
  float: boolean;
  fixed: boolean;
  opacity: string;
  visible: boolean;
  panels: HTMLElement[];
  panelSize: number;
  tabPad: number;
  look: DockLook;
  center: DOMRect | null;
  centerMargins: CenterMargins | null;
  transition: string;
}

export interface DockLook {
  top: number;
  position: string;
  width: string;
  height: string;
  boxShadow: string;
  borderRadius: string;
}

export function captureDock(el: HTMLElement, position: string): DockSnapshot {
  const property = sizeProperty(position);
  const size = el.style[property];
  const renderedSize = el.getBoundingClientRect()[property];
  const parsed = Number.parseFloat(size);
  const sizeValue = Number.isFinite(parsed) ? parsed : renderedSize;
  const float = el.classList.contains('layout--float');
  const look = snapshot(el);
  const panels = visiblePanels(el);
  let panelSize = 0;
  for (const panel of panels) {
    const value = panel.getBoundingClientRect()[property];
    if (value > panelSize) panelSize = value;
  }
  const opacity = el.style.opacity;
  const centerEl = centerOf(el);
  const centerStyle = centerEl ? getComputedStyle(centerEl) : null;
  return {
    size,
    sizeValue,
    renderedSize,
    float,
    fixed: look.position === 'fixed',
    opacity,
    /* 浮动态靠透明度显隐；固定态靠内联尺寸收成 0。 */
    visible: float ? opacity !== '0' : sizeValue > 0.5,
    panels,
    panelSize,
    tabPad: currentTabPad(el, position),
    look,
    center: centerEl?.getBoundingClientRect() ?? null,
    centerMargins: centerStyle
      ? {
          top: Number.parseFloat(centerStyle.marginTop) || 0,
          right: Number.parseFloat(centerStyle.marginRight) || 0,
          bottom: Number.parseFloat(centerStyle.marginBottom) || 0,
          left: Number.parseFloat(centerStyle.marginLeft) || 0,
        }
      : null,
    transition: el.style.transition,
  };
}

export function visiblePanels(el: HTMLElement): HTMLElement[] {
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
export function targetTabPad(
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

export function snapshot(el: HTMLElement): DockLook {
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
export function tabPadHost(dockEl: HTMLElement, position: string): HTMLElement | null {
  const center = centerOf(dockEl);
  if (!center || position === 'Bottom') return null;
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
export function tabPadSlot(host: HTMLElement, position: string): TabPadSlot | null {
  if (position !== 'Right') return { el: host, property: 'paddingLeft' };
  if (document.body.classList.contains('body--mac')) return { el: host, property: 'paddingRight' };
  const last = host.lastElementChild;
  return last instanceof HTMLElement ? { el: last, property: 'marginRight' } : null;
}

/** 内联样式用的 kebab 名（marginRight -> margin-right）。 */
export function cssProperty(property: TabPadProperty): string {
  return property.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
}

/** 切换前读一次当前 padding，供 animateTabPad 当起点。 */
export function currentTabPad(dockEl: HTMLElement, position: string): number {
  const host = tabPadHost(dockEl, position);
  const slot = host ? tabPadSlot(host, position) : null;
  return slot ? Number.parseFloat(getComputedStyle(slot.el)[slot.property]) || 0 : 0;
}

/** 停靠栏所在布局里的中间区。分屏下每块布局各有一个，不能全局取第一个。 */
export function centerOf(el: HTMLElement): HTMLElement | null {
  return el.closest('.layout')?.querySelector<HTMLElement>('.layout__center') ?? null;
}

/** 固定态开合时该补间哪个尺寸属性。底栏用 height，左右栏用 width。 */
export function sizeProperty(position: string): 'width' | 'height' {
  return position === 'Bottom' ? 'height' : 'width';
}

export const RAIL_VARS = { Left: '--ts-dock-rail-left', Right: '--ts-dock-rail-right' } as const;

function railWidth(position: string): number {
  const id = position === 'Right' ? 'dockRight' : 'dockLeft';
  return document.getElementById(id)?.clientWidth ?? 42;
}

/** 浮动态贴图标条停靠，位置写在 CSS 变量里，主题改了 dock 宽度也不用改插件。 */
export function syncRail(position: string): void {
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
export function slideOffset(position: string): string | null {
  if (position === 'Bottom') return null;
  const width = railWidth(position);
  return position === 'Right' ? `${width}px 0` : `-${width}px 0`;
}
