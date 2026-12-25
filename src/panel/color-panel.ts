import { Hct, argbFromHex, hexFromArgb } from '@material/material-color-utilities';
import { motionFrame, motionTiming, reducedMotion, startFrom } from '../features/motion';
import { m3SchemeRoles, onSeedTextColor, type M3SchemeRoles } from '../features/m3-palette';
import { isHexColor } from '../config/util';
import { insertStyle } from '../lifecycle';

export interface ColorPickerOptions {
  title: string;
  value: string;
  defaultValue: string;
  /** 当前配色风格（如 tonal-spot），色板预览据此计算；缺省按 Tonal Spot。 */
  scheme?: string;
  /** 锚点：色块按钮，弹层贴着它弹出。 */
  anchor: HTMLElement;
  t: (key: string) => string;
  onChange(value: string): void;
}

const PANEL_CLASS = 'theme-settings-color-panel';
const STYLE_ID = 'theme-settings-color-style';

/* 三张角色色卡：色块用角色色，卡内文字用对应的 on* 前景角色（对比度由规范保证），点击复制 HEX。 */
const PREVIEW_CARDS: Array<{
  role: keyof Pick<M3SchemeRoles, 'primary' | 'secondary' | 'tertiary'>;
  onRole: keyof Pick<M3SchemeRoles, 'onPrimary' | 'onSecondary' | 'onTertiary'>;
  fallback: string;
}> = [
  { role: 'primary', onRole: 'onPrimary', fallback: 'Primary' },
  { role: 'secondary', onRole: 'onSecondary', fallback: 'Secondary' },
  { role: 'tertiary', onRole: 'onTertiary', fallback: 'Tertiary' },
];

const STYLE_TEXT = `
@keyframes theme-settings-panel-scale {
  from {
    scale: var(--ts-from-scale, 0.8);
  }
  to {
    scale: 1;
  }
}
@keyframes theme-settings-panel-fade {
  from {
    opacity: var(--ts-from-opacity, 0);
  }
  to {
    opacity: 1;
  }
}
.${PANEL_CLASS} {
  --cp-bg: var(--ts-color-panel-background, var(--b3-menu-background, var(--b3-theme-surface)));
  --cp-on-surface: var(--b3-theme-on-surface, var(--b3-theme-on-background));
  --cp-on-surface-variant: var(--ts-color-panel-on-surface-variant, var(--b3-theme-on-surface-variant, var(--b3-theme-on-surface-light, var(--b3-theme-on-background))));
  --cp-primary: var(--b3-theme-primary);
  --cp-outline: var(--b3-border-color, color-mix(in oklab, var(--cp-on-surface) 20%, transparent));

  position: fixed;
  /* 兜底层级；实际值由 syncLayer() 按宿主当前计数覆盖，写死会被之后打开的弹窗盖住。 */
  z-index: 30;
  width: 328px;
  max-width: calc(100vw - 16px);
  max-height: calc(100dvh - 16px);
  overflow: auto;
  scrollbar-width: none;
  box-sizing: border-box;
  padding: 20px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  /* 浮层是菜单式对话框，用 dialog 的 corner-extra-large（28dp），不套设置页 segmented list 卡片。 */
  border-radius: 28px;
  background: var(--cp-bg);
  border: 0;
  /* 对齐 M3 menu：无描边 + elevation level2。不要从 --b3-theme-on-background 混阴影——暗色下会变发光。 */
  box-shadow: var(--ts-color-panel-shadow, 0 1px 2px 0 color-mix(in oklab, black 30%, transparent), 0 2px 6px 2px color-mix(in oklab, black 15%, transparent));
  font-size: 13px;
  line-height: 20px;
  color: var(--cp-on-surface);
  /* 容器在打开时 programmatic focus 用于键盘兜底；宿主给可聚焦节点画橙黄 :focus 框，浮层不画容器焦点环。 */
  outline: none;
  animation:
    theme-settings-panel-scale var(--ts-motion-fast-spatial-duration) var(--ts-from-scale-easing, var(--ts-motion-fast-spatial-easing)),
    theme-settings-panel-fade var(--ts-motion-fast-effects);
  transform-origin: top left;
}
.${PANEL_CLASS}::-webkit-scrollbar {
  display: none;
}
.${PANEL_CLASS},
.${PANEL_CLASS} * {
  box-sizing: border-box;
}
/* Hero 种子色横幅：不设固定高度，用 14px 上下内距撑出舒展留白；底色与文字色由 paint 写入。 */
.${PANEL_CLASS}__hero {
  position: relative;
  border-radius: 16px;
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.08);
  transition: background-color var(--ts-motion-fast-effects), color var(--ts-motion-fast-effects);
}
.${PANEL_CLASS}__hero:has(input:focus-visible) {
  outline: 2px solid var(--cp-primary);
  outline-offset: 3px;
}
.${PANEL_CLASS}__hero-txt {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.${PANEL_CLASS}__hero-label {
  font-size: 12px;
  line-height: 16px;
  opacity: 0.85;
}
.${PANEL_CLASS}__hero-hex {
  font-family: var(--b3-font-family-code, monospace);
  font-size: 15px;
  line-height: 22px;
  font-weight: 600;
  letter-spacing: 0.02em;
  font-variant-numeric: tabular-nums;
}
.${PANEL_CLASS}__hero-icon {
  width: 36px;
  height: 36px;
  flex: none;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, currentColor 14%, transparent);
  transition: transform var(--ts-motion-fast-spatial), background-color var(--ts-motion-fast-effects);
}
.${PANEL_CLASS}__hero:hover .${PANEL_CLASS}__hero-icon {
  background: color-mix(in srgb, currentColor 22%, transparent);
  transform: scale(1.05);
}
.${PANEL_CLASS}__hero:active .${PANEL_CLASS}__hero-icon {
  transform: scale(0.95);
}
.${PANEL_CLASS}__hero-icon svg {
  width: 18px;
  height: 18px;
}
/* 原生取色 input 铺满整块 Hero 横幅：input 矩形与横幅同宽同位置，原生点击即可唤起（无需 JS 转发）。 */
.${PANEL_CLASS}__color-input {
  position: absolute;
  inset: 0;
  z-index: 2;
  width: 100%;
  height: 100%;
  margin: 0;
  padding: 0;
  border: 0;
  border-radius: inherit;
  opacity: 0;
  cursor: pointer;
}

.${PANEL_CLASS}__swatch-row {
  display: flex;
  gap: 6px;
}
.${PANEL_CLASS}__swatch-card {
  flex: 1 1 0;
  min-width: 0;
  height: 56px;
  margin: 0;
  border: 0;
  border-radius: 12px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: flex-start;
  gap: 2px;
  font: inherit;
  cursor: pointer;
  transition: background-color var(--ts-motion-fast-effects), color var(--ts-motion-fast-effects), transform var(--ts-motion-fast-spatial);
}
.${PANEL_CLASS}__swatch-card:hover {
  transform: scale(1.02);
}
.${PANEL_CLASS}__swatch-card:active {
  transform: scale(0.98);
}
.${PANEL_CLASS}__swatch-card:focus-visible {
  outline: 2px solid var(--cp-primary);
  outline-offset: 2px;
}
.${PANEL_CLASS}__swatch-name {
  font-size: 12px;
  line-height: 16px;
  font-weight: 500;
}
/* 字族与字号统一走宿主正文字体令牌，第二行（HEX 与「已复制」反馈）与第一行同为 12/16，
   避免「已复制」中文落进等宽英文字体栈而显小、显跳。 */
.${PANEL_CLASS}__swatch-hex {
  font-family: var(--b3-font-family, inherit);
  font-size: 12px;
  line-height: 16px;
  font-variant-numeric: tabular-nums;
  opacity: 0.9;
}
.${PANEL_CLASS}__swatch-card[data-copied='true'] .${PANEL_CLASS}__swatch-hex {
  opacity: 1;
  font-weight: 500;
}
/* 滑块直接复用宿主 .b3-slider 和插件 slider 功能的 M3 轨道/手柄，不再叠一条独立的渐变色带。 */
.${PANEL_CLASS}__sliders {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 4px;
}
.${PANEL_CLASS}__slider {
  display: grid;
  grid-template-columns: 1fr auto;
  row-gap: 4px;
}
.${PANEL_CLASS}__slider-name {
  font-size: 12px;
  line-height: 16px;
  font-weight: 500;
  color: var(--cp-on-surface-variant);
}
.${PANEL_CLASS}__slider-value {
  font-size: 12px;
  line-height: 16px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--cp-on-surface);
}
.${PANEL_CLASS}__slider .config-range__desktop {
  grid-column: 1 / -1;
  width: 100%;
}
.${PANEL_CLASS}__slider input {
  width: 100%;
  min-width: 0;
}
.${PANEL_CLASS}__actions {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
}
@keyframes theme-settings-panel-exit-scale {
  from {
    scale: var(--ts-from-scale, 1);
  }
  to {
    scale: 0.8;
  }
}
@keyframes theme-settings-panel-exit-fade {
  from {
    opacity: var(--ts-from-opacity, 1);
  }
  to {
    opacity: 0;
  }
}
.${PANEL_CLASS}--closing {
  pointer-events: none;
  animation:
    theme-settings-panel-exit-scale var(--ts-motion-fast-spatial-duration) var(--ts-from-scale-easing, var(--ts-motion-fast-spatial-easing)) both,
    theme-settings-panel-exit-fade var(--ts-motion-fast-effects) both;
}
`;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function hexFromHct(hue: number, chroma: number, tone: number): string {
  return hexFromArgb(Hct.from(clamp(hue, 0, 360), clamp(chroma, 0, 150), clamp(tone, 0, 100)).toInt());
}

interface Slider {
  row: HTMLElement;
  input: HTMLInputElement;
  /** 宿主 tooltip 读容器上的 aria-label。 */
  valueBox: HTMLElement;
  value: HTMLElement;
  unit: string;
}

function buildSlider(label: string, max: number, unit: string): Slider {
  const row = document.createElement('label');
  row.className = `${PANEL_CLASS}__slider`;

  const name = document.createElement('span');
  name.className = `${PANEL_CLASS}__slider-name`;
  name.textContent = label;

  // 与宿主 .config-item .config-range 对齐：wrapper 用 config-range__desktop，
  // tooltip 走 wrapper 的 aria-label，交给插件 slider 功能画 M3 轨道和手柄。
  const valueBox = document.createElement('div');
  valueBox.className = 'config-range__desktop b3-tooltips b3-tooltips__n fn__flex-center';

  const input = document.createElement('input');
  input.className = 'b3-slider fn__size200';
  input.type = 'range';
  input.min = '0';
  input.max = String(max);
  // HCT 分量按整数步进更符合 M3 档位习惯（tone 40 / chroma 65 等）；未拖分量仍留原精度。
  input.step = '1';
  input.setAttribute('aria-label', label);

  const value = document.createElement('span');
  value.className = `${PANEL_CLASS}__slider-value`;

  valueBox.append(input);
  row.append(name, value, valueBox);
  return { row, input, valueBox, value, unit };
}

/**
 * 程序化改 value 不会触发 input 事件，滑块的装饰轨道和手柄会停在旧位置；
 * 补一个 change 让插件的 slider 功能重新同步 --slider-ratio。值没变就不写 DOM 和属性，少触发 MutationObserver。
 */
function paintSlider(slider: Slider, next: number): void {
  const text = String(Math.round(next));
  const valueText = text + slider.unit;
  const changed = slider.input.value !== text;
  if (changed) slider.input.value = text;
  if (slider.valueBox.getAttribute('aria-label') !== valueText) slider.valueBox.setAttribute('aria-label', valueText);
  if (slider.value.textContent !== valueText) slider.value.textContent = valueText;
  if (changed) slider.input.dispatchEvent(new Event('change', { bubbles: true }));
}

/**
 * 宿主每次开弹窗都取 ++window.siyuan.zIndex，这个计数在会话内单调递增，
 * 所以任何写死的层级迟早会被盖住。取当前计数 +1，并同步推进计数，
 * 让之后打开的弹窗仍然排在本面板之上。
 */
function syncLayer(panel: HTMLElement): void {
  const siyuan = window.siyuan;
  if (!siyuan || typeof siyuan.zIndex !== 'number') return;
  panel.style.zIndex = String(++siyuan.zIndex);
}

function positionPanel(panel: HTMLElement, anchor: HTMLElement): void {
  const rect = anchor.getBoundingClientRect();
  const gap = 8;
  // 进场 scale 从 0.8 开始，getBoundingClientRect 会低估弹层最终占用的空间。
  const width = panel.offsetWidth;
  const height = panel.offsetHeight;
  const left = rect.left - gap - width;
  const right = rect.right + gap;
  const fitsLeft = left >= gap;
  const fitsRight = right + width <= window.innerWidth - gap;
  const center = rect.top + rect.height / 2;
  const top = clamp(center - height / 2, gap, window.innerHeight - height - gap);

  if (fitsLeft || fitsRight) {
    panel.style.left = `${Math.round(fitsLeft ? left : right)}px`;
    panel.style.top = `${Math.round(top)}px`;
    panel.style.transformOrigin = `${fitsLeft ? 'right' : 'left'} ${clamp(center - top, 0, height)}px`;
  } else {
    panel.style.left = `${Math.round((window.innerWidth - width) / 2)}px`;
    panel.style.top = `${Math.round((window.innerHeight - height) / 2)}px`;
    panel.style.transformOrigin = 'center';
  }
}

/** 当前打开的面板：同锚点未关闭时不重放动画；不同锚点先关旧面板，避免两层阴影叠加。 */
let active: { anchor: HTMLElement; panel: HTMLElement; dispose(): void } | undefined;

export function disposeColorPicker(): void {
  active?.dispose();
}

/** 单一浮层表面：Hero 种子色横幅（整块点击唤起原生取色）+ 三张角色色卡（纯留白分组）+ 宿主 M3 滑块 + 右对齐操作行。 */
export function openColorPicker(options: ColorPickerOptions): void {
  const previous = active?.anchor === options.anchor ? active.panel : undefined;
  if (previous && !previous.inert) return;
  const frame = previous && motionFrame(previous);
  disposeColorPicker();
  const styleHandle = insertStyle(STYLE_ID, STYLE_TEXT);

  const text = (key: string, fallback: string): string => {
    const value = options.t(key);
    return value && value !== key ? value : fallback;
  };

  const panel = document.createElement('div');
  panel.className = PANEL_CLASS;
  if (frame) startFrom(panel, frame);
  panel.setAttribute('role', 'dialog');
  panel.tabIndex = -1;
  if (reducedMotion()) panel.style.animation = 'none';
  panel.setAttribute('aria-label', options.title);

  let hue = 0;
  let chroma = 0;
  let tone = 0;
  let value = options.value;

  /* Hero 种子色横幅：HEX 只读展示，原生取色 input 铺满整块横幅，input 矩形与横幅同宽同位置。 */
  const hero = document.createElement('div');
  hero.className = `${PANEL_CLASS}__hero`;
  const heroTxt = document.createElement('div');
  heroTxt.className = `${PANEL_CLASS}__hero-txt`;
  const heroLabel = document.createElement('span');
  heroLabel.className = `${PANEL_CLASS}__hero-label`;
  heroLabel.textContent = options.title;
  const hexText = document.createElement('span');
  hexText.className = `${PANEL_CLASS}__hero-hex`;
  heroTxt.append(heroLabel, hexText);

  const heroIcon = document.createElement('div');
  heroIcon.className = `${PANEL_CLASS}__hero-icon`;
  heroIcon.setAttribute('aria-hidden', 'true');
  heroIcon.innerHTML =
    '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 22q-2.05 0-3.875-.788t-3.187-2.15t-2.15-3.187T2 12q0-2.075.813-3.9t2.2-3.175T8.25 2.788T12.2 2q2 0 3.775.688t3.113 1.9t2.125 2.875T22 11.05q0 2.875-1.75 4.413T16 17h-1.85q-.225 0-.312.125t-.088.275q0 .3.375.863t.375 1.287q0 1.25-.687 1.85T12 22m-4.425-9.425Q8 12.15 8 11.5t-.425-1.075T6.5 10t-1.075.425T5 11.5t.425 1.075T6.5 13t1.075-.425m3-4Q11 8.15 11 7.5t-.425-1.075T9.5 6t-1.075.425T8 7.5t.425 1.075T9.5 9t1.075-.425m5 0Q16 8.15 16 7.5t-.425-1.075T14.5 6t-1.075.425T13 7.5t.425 1.075T14.5 9t1.075-.425m3 4Q19 12.15 19 11.5t-.425-1.075T17.5 10t-1.075.425T16 11.5t.425 1.075T17.5 13t1.075-.425"/></svg>';

  const customLabel = text('settings.color.custom', 'Custom color');
  const colorInput = document.createElement('input');
  colorInput.type = 'color';
  colorInput.className = `${PANEL_CLASS}__color-input`;
  colorInput.setAttribute('aria-label', customLabel);
  colorInput.title = customLabel;
  colorInput.addEventListener('input', () => {
    const next = colorInput.value.toLowerCase();
    if (isHexColor(next)) apply(next, true);
  });
  hero.append(heroTxt, heroIcon, colorInput);

  const swatchRow = document.createElement('div');
  swatchRow.className = `${PANEL_CLASS}__swatch-row`;
  const copiedLabel = text('settings.color.copied', 'Copied');
  const cardEntries = PREVIEW_CARDS.map(({ role, onRole, fallback }) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = `${PANEL_CLASS}__swatch-card`;
    card.dataset.role = role;
    const label = text(`settings.color.roles.${role}`, fallback);
    const nameEl = document.createElement('span');
    nameEl.className = `${PANEL_CLASS}__swatch-name`;
    nameEl.textContent = label;
    const hexEl = document.createElement('span');
    hexEl.className = `${PANEL_CLASS}__swatch-hex`;
    card.append(nameEl, hexEl);
    swatchRow.append(card);
    return { card, hexEl, role, onRole, hexText: '', label };
  });

  const sliders = document.createElement('div');
  sliders.className = `${PANEL_CLASS}__sliders`;

  const hueRow = buildSlider(options.t('settings.color.hue'), 360, '°');
  const chromaRow = buildSlider(options.t('settings.color.chroma'), 150, '');
  const toneRow = buildSlider(options.t('settings.color.tone'), 100, '');
  const onSlider = (event: Event) => {
    if (event.target === hueRow.input) hue = hueRow.input.valueAsNumber;
    if (event.target === chromaRow.input) chroma = chromaRow.input.valueAsNumber;
    if (event.target === toneRow.input) tone = toneRow.input.valueAsNumber;
    paint(true);
  };
  for (const row of [hueRow, chromaRow, toneRow]) row.input.addEventListener('input', onSlider);
  sliders.append(hueRow.row, chromaRow.row, toneRow.row);

  const actions = document.createElement('div');
  actions.className = `${PANEL_CLASS}__actions`;

  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'b3-button b3-button--text';
  reset.textContent = options.t('settings.reset');
  reset.addEventListener('click', () => apply(options.defaultValue, true));

  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'b3-button';
  done.textContent = options.t('settings.color.confirm');

  actions.append(reset, done);
  panel.append(hero, swatchRow, sliders, actions);

  let previewKey = '';
  let copyTimer: number | undefined;
  let lastHeroBg = '';
  let lastHeroFg = '';
  let lastNotified = options.value.toLowerCase();
  let activePointerId: number | null = null;

  const restoreCardHex = () => {
    if (copyTimer !== undefined) {
      window.clearTimeout(copyTimer);
      copyTimer = undefined;
    }
    for (const entry of cardEntries) {
      if (entry.hexEl.textContent !== entry.hexText) entry.hexEl.textContent = entry.hexText;
      if (entry.card.dataset.copied) delete entry.card.dataset.copied;
      entry.card.setAttribute('aria-label', `${entry.label} ${entry.hexText}`);
    }
  };

  const paintPreview = () => {
    const dark = document.documentElement.getAttribute('data-theme-mode') === 'dark';
    const nextPreviewKey = `${value.toLowerCase()}|${options.scheme ?? ''}|${dark}`;
    if (nextPreviewKey === previewKey) return;
    restoreCardHex();
    const roles = m3SchemeRoles(value, options.scheme, dark);
    for (const entry of cardEntries) {
      const hex = roles[entry.role];
      entry.hexText = hex;
      entry.hexEl.textContent = hex;
      entry.card.style.backgroundColor = hex;
      entry.card.style.color = roles[entry.onRole];
      entry.card.title = hex;
      entry.card.setAttribute('aria-label', `${entry.label} ${hex}`);
    }
    previewKey = nextPreviewKey;
  };

  for (const entry of cardEntries) {
    entry.card.addEventListener('click', () => {
      restoreCardHex();
      const hex = entry.hexText;
      if (navigator.clipboard) navigator.clipboard.writeText(hex).catch(() => {});
      entry.hexEl.textContent = copiedLabel;
      entry.card.dataset.copied = 'true';
      entry.card.setAttribute('aria-label', `${entry.label} ${copiedLabel}`);
      copyTimer = window.setTimeout(() => {
        copyTimer = undefined;
        restoreCardHex();
      }, 1000);
    });
  }

  /* 实测一次全局调色板换色会让浏览器对整页 3000+ 节点重算样式、布局并重绘（~150ms/次）。指针拖动中
   * 每帧全局换色，无论每帧一次还是固定间隔节流都会造成周期性长帧卡顿；因此指针拖动只即时更新本地
   * 滑块、Hero 横幅与配色预览色卡（复用 Scheme 实例），全局调色板统一在松手时一次落盘。键盘步进等无指针拖动
   * 的输入仍即时生效。 */
  const flushNotify = () => {
    if (value.toLowerCase() === lastNotified) return;
    lastNotified = value.toLowerCase();
    options.onChange(value);
  };

  const scheduleNotify = () => {
    if (activePointerId === null) flushNotify();
  };

  const paint = (notify: boolean, exact?: string) => {
    value = exact ?? hexFromHct(hue, chroma, tone);
    paintSlider(hueRow, hue);
    paintSlider(chromaRow, chroma);
    paintSlider(toneRow, tone);

    if (hexText.textContent !== value) hexText.textContent = value;
    if (lastHeroBg !== value) {
      hero.style.backgroundColor = value;
      lastHeroBg = value;
    }
    const heroFg = onSeedTextColor(value);
    if (lastHeroFg !== heroFg) {
      hero.style.color = heroFg;
      lastHeroFg = heroFg;
    }
    if (colorInput.value !== value) colorInput.value = value;

    const isDefault = value.toLowerCase() === options.defaultValue.toLowerCase();
    if (reset.disabled !== isDefault) reset.disabled = isDefault;

    paintPreview();
    if (notify) scheduleNotify();
  };

  const apply = (next: string, notify: boolean) => {
    const hct = Hct.fromInt(argbFromHex(next));
    hue = hct.hue;
    chroma = hct.chroma;
    tone = hct.tone;
    paint(notify, next.toLowerCase());
    // 原生取色、重置都是离散动作，立即生效。
    if (notify) flushNotify();
  };

  document.body.append(panel);
  syncLayer(panel);
  positionPanel(panel, options.anchor);

  const events = new AbortController();
  let timer: number | undefined;
  const dispose = () => {
    activePointerId = null;
    flushNotify();
    events.abort();
    window.clearTimeout(timer);
    window.clearTimeout(copyTimer);
    panel.remove();
    styleHandle.dispose();
    if (active?.dispose === dispose) active = undefined;
  };
  active = { anchor: options.anchor, panel, dispose };

  const close = (returnFocus: boolean) => {
    if (events.signal.aborted) return;
    activePointerId = null;
    flushNotify();
    events.abort();
    if (returnFocus) options.anchor.focus({ preventScroll: true });
    const { duration } = motionTiming(getComputedStyle(panel), 'fast-effects');
    if (!duration) return dispose();
    startFrom(panel, motionFrame(panel));
    panel.inert = true;
    panel.classList.add(PANEL_CLASS + '--closing');
    panel.addEventListener('animationend', (event) => {
      if (event.target === panel && event.animationName === 'theme-settings-panel-exit-fade') dispose();
    });
    timer = window.setTimeout(dispose, duration + 50);
  };

  const capture = { capture: true, signal: events.signal };
  const endDragSession = () => {
    if (activePointerId === null) return;
    activePointerId = null;
    flushNotify();
  };
  sliders.addEventListener(
    'pointerdown',
    (event) => {
      if (activePointerId !== null) return;
      activePointerId = event.pointerId;
    },
    capture
  );
  // 绝不用 change 结束拖动会话：Chromium 的 range 会在手势中段（pointerup 之前）派发 change，
  // 一旦用它收尾，后半段 pointermove 就会逐 input 全量换色，造成时卡时不卡。只认指针抬起/取消/失焦。
  window.addEventListener('pointerup', endDragSession, capture);
  window.addEventListener('pointercancel', endDragSession, capture);
  window.addEventListener('blur', endDragSession, { signal: events.signal });
  done.addEventListener('click', () => close(true), { signal: events.signal });
  document.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target;
      if (target instanceof Node && (panel.contains(target) || options.anchor.contains(target))) return;
      close(false);
    },
    capture
  );
  // 浮层挂在 body 下。宿主弹窗会把 Tab 焦点拉回后面的设置列表。
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' && event.key !== 'Tab') return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') return close(true);
      const controls = Array.from(panel.querySelectorAll<HTMLElement>('input:enabled, button:enabled'));
      const index = controls.findIndex((item) => item === document.activeElement);
      const next = event.shiftKey ? (index <= 0 ? controls.length - 1 : index - 1) : (index + 1) % controls.length;
      controls[next]?.focus();
    },
    capture
  );
  const reposition = () => positionPanel(panel, options.anchor);
  window.addEventListener('resize', reposition, { signal: events.signal });
  document.addEventListener(
    'scroll',
    (event) => {
      if (event.target instanceof Element && event.target.contains(options.anchor)) reposition();
    },
    capture
  );

  apply(options.value, false);
  panel.focus({ preventScroll: true });
}
