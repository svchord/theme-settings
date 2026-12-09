import { Hct, argbFromHex, hexFromArgb } from '@material/material-color-utilities';
import { isHexColor } from '../config/util';

export interface ColorPickerOptions {
  title: string;
  value: string;
  defaultValue: string;
  /** 锚点：色块按钮，弹层贴着它弹出。 */
  anchor: HTMLElement;
  t: (key: string) => string;
  onChange(value: string): void;
}

const PANEL_CLASS = 'theme-settings-color-panel';
const STYLE_ID = 'theme-settings-color-style';

const STYLE_TEXT = `
@keyframes theme-settings-panel-scale {
  from {
    scale: 0.8;
  }
  to {
    scale: 1;
  }
}
@keyframes theme-settings-panel-fade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
.${PANEL_CLASS} {
  position: fixed;
  /* 兜底层级；实际值由 syncLayer() 按宿主当前计数覆盖，写死会被之后打开的弹窗盖住。 */
  z-index: 30;
  width: 300px;
  max-height: calc(100vh - 16px);
  overflow: auto;
  box-sizing: border-box;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  border-radius: 12px;
  /* 与宿主设置弹窗的 .config__panel 同色（surface-container，主题挂在 menu-background 上）。 */
  background: var(--b3-menu-background, var(--b3-theme-surface));
  border: 1px solid var(--b3-border-color);
  box-shadow: 0 2px 8px 2px color-mix(in oklab, var(--b3-theme-on-background) 15%, transparent);
  font-size: 13px;
  color: var(--b3-theme-on-background);
  /* M3 Expressive 弹簧进场：spatial 管缩放（可过冲）420ms，effects 管淡入 149ms。 */
  animation:
    theme-settings-panel-scale 420ms linear(0, 0.0425, 0.137, 0.2759, 0.4154, 0.5675, 0.695, 0.8163, 0.9065, 0.983, 1.033, 1.0688, 1.0867, 1.0937, 1.0916, 1.0828, 1.0713, 1.0569, 1.0437, 1.0301, 1.0193, 1.0094, 1.0023, 0.9971, 0.9933, 0.9911, 0.9903, 0.9903, 0.991, 0.9921, 0.9933, 0.9947, 0.9959, 0.9971, 0.998, 0.9987, 0.9993, 0.9997, 0.9999, 1, 1),
    theme-settings-panel-fade 149ms linear(0, 0.0259, 0.0703, 0.1484, 0.2368, 0.3273, 0.3934, 0.4765, 0.5523, 0.62, 0.6654, 0.719, 0.7653, 0.7955, 0.8304, 0.8599, 0.8846, 0.9005, 0.9185, 0.9334, 0.9458, 0.9536, 0.9624, 0.9696, 0.9741, 0.9792, 0.9834, 0.9867, 0.9889, 0.9912, 0.9931, 0.9943, 0.9956, 0.9967, 0.9975, 0.9981, 0.9986, 0.9991, 0.9995, 0.9997, 1);
  transform-origin: top left;
}
/* 对齐 material-web theme-changer 的 #hex：标签 + 48px 圆形取色器。 */
.${PANEL_CLASS}__hex {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border-radius: 16px;
  background: var(--b3-theme-background);
}
.${PANEL_CLASS}__hex-main {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.${PANEL_CLASS}__hex-title {
  font-size: 14px;
  color: var(--b3-theme-on-surface);
}
.${PANEL_CLASS}__hex-value {
  width: 100%;
  box-sizing: border-box;
  padding: 0;
  border: 0;
  background: transparent;
  font-family: var(--b3-font-family-code);
  font-size: 12px;
  color: var(--b3-theme-on-surface-variant);
}
.${PANEL_CLASS}__hex-value:focus-visible {
  outline: none;
  color: var(--b3-theme-on-surface);
}
.${PANEL_CLASS}__hex-swatch {
  position: relative;
  width: 48px;
  height: 48px;
  flex: none;
  border-radius: 50%;
  overflow: hidden;
  border: 1px solid var(--b3-border-color);
}
.${PANEL_CLASS}__hex-swatch input {
  position: absolute;
  inset: -50%;
  width: 200%;
  height: 200%;
  padding: 0;
  border: none;
  cursor: pointer;
}
/* 对齐 theme-changer 的 .sliders 卡片。 */
.${PANEL_CLASS}__sliders {
  display: flex;
  flex-direction: column;
  padding: 4px 12px;
  border-radius: 16px;
  background: var(--b3-theme-background);
}
.${PANEL_CLASS}__slider {
  display: grid;
  grid-template-columns: 32px 1fr 28px;
  align-items: center;
  gap: 8px;
  padding: 10px 0;
}
.${PANEL_CLASS}__slider-name {
  font-size: 12px;
  color: var(--b3-theme-on-surface-variant);
}
.${PANEL_CLASS}__slider input {
  width: 100%;
  min-width: 0;
}
.${PANEL_CLASS}__slider-value {
  font-size: 12px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--b3-theme-on-surface-variant);
}
.${PANEL_CLASS}__hue-strip {
  position: relative;
  height: 12px;
  margin: 0 12px 12px;
  border-radius: 6px;
  cursor: pointer;
  touch-action: none;
  background: linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00);
}
.${PANEL_CLASS}__hue-thumb {
  position: absolute;
  top: 50%;
  width: 16px;
  height: 16px;
  margin: -8px 0 0 -8px;
  border-radius: 50%;
  border: 2px solid var(--b3-theme-surface);
  box-shadow: 0 0 0 1px color-mix(in oklab, var(--b3-theme-on-background) 30%, transparent);
  pointer-events: none;
}
@keyframes theme-settings-panel-exit-scale {
  from {
    scale: 1;
  }
  to {
    scale: 0.8;
  }
}
@keyframes theme-settings-panel-exit-fade {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}
.${PANEL_CLASS}--closing {
  pointer-events: none;
  /* 退场用 accelerate（0.3, 0, 0.8, 0.15）：弹簧曲线是为进场设计的，
     反向播放会「先快后慢」，看起来像卡住；M3 退场本来就该加速离开。 */
  animation:
    theme-settings-panel-exit-scale 149ms cubic-bezier(0.3, 0, 0.8, 0.15) both,
    theme-settings-panel-exit-fade 149ms cubic-bezier(0.3, 0, 0.8, 0.15) both;
}
.${PANEL_CLASS}__actions {
  display: flex;
  align-items: center;
  gap: 4px;
  padding-top: 4px;
}
.${PANEL_CLASS}__actions .fn__flex-1 {
  flex: 1;
}
`;

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = STYLE_TEXT;
  document.head.append(style);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function hexFromHct(hue: number, chroma: number, tone: number): string {
  return hexFromArgb(Hct.from(clamp(hue, 0, 360), clamp(chroma, 0, 150), clamp(tone, 0, 100)).toInt());
}

interface Slider {
  row: HTMLElement;
  input: HTMLInputElement;
  /** 宿主把当前值挂在滑块容器的 aria-label 上，tooltip 和主题的进度兜底都读它。 */
  valueBox: HTMLElement;
  value: HTMLElement;
}

function buildSlider(label: string, max: number): Slider {
  const row = document.createElement('label');
  row.className = `${PANEL_CLASS}__slider`;

  const name = document.createElement('span');
  name.className = `${PANEL_CLASS}__slider-name`;
  name.textContent = label;

  // 与宿主的 .config-item .config-range 对齐：wrapper 用 config-range__desktop，
  // 进度值走 wrapper 的 aria-label（主题据此推出 --slider-parent-value）。
  const valueBox = document.createElement('div');
  valueBox.className = 'config-range__desktop b3-tooltips b3-tooltips__n fn__flex-center';

  const input = document.createElement('input');
  input.className = 'b3-slider fn__size200';
  input.type = 'range';
  input.min = '0';
  input.max = String(max);
  input.step = '1';

  const value = document.createElement('span');
  value.className = `${PANEL_CLASS}__slider-value`;

  valueBox.append(input);
  row.append(name, valueBox, value);
  return { row, input, valueBox, value };
}

/**
 * 程序化改 value 不会触发 input 事件，滑块的装饰 thumb 会停在旧位置；
 * 补一个 change 让滑块 feature 重新同步（取色器和重置都走这条路径）。
 */
function paintSlider(slider: Slider, next: number): void {
  const text = String(next);
  const changed = slider.input.value !== text;
  slider.input.value = text;
  slider.valueBox.setAttribute('aria-label', text);
  slider.value.textContent = text;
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
  const size = panel.getBoundingClientRect();
  const gap = 8;

  let left = rect.right - size.width;
  let top = rect.bottom + gap;

  if (left < gap) left = gap;
  if (left + size.width > window.innerWidth - gap) left = window.innerWidth - size.width - gap;
  if (top + size.height > window.innerHeight - gap) top = rect.top - size.height - gap;
  if (top < gap) top = gap;

  panel.style.left = `${Math.round(left)}px`;
  panel.style.top = `${Math.round(top)}px`;
  /* 缩放起点贴着锚点：弹在下方从顶边展开，弹在上方从底边展开；左右同理。
     固定 top left 时，向上弹的面板会「从左上角长出来」，看着很怪。 */
  const below = top >= rect.bottom;
  const alignLeft = left >= rect.left;
  panel.style.transformOrigin = `${below ? 'top' : 'bottom'} ${alignLeft ? 'left' : 'right'}`;
}

/**
 * 种子色取色面板。
 *
 * 结构照 material-web theme-changer：Hex 行（圆形取色器）+ HCT 滑杆卡片。
 * 滑杆本身用宿主的 .b3-slider，数值容器带 aria-label（tooltip 与主题兜底共用）。
 * 不画「示例界面」——palette 是主题级、全局生效的，弹层打开时整个界面就是预览。
 */
/**
 * 当前打开的面板。重复点色块会再次调用 openColorPicker：
 * - 同一个锚点：直接返回，不重开（重开等于把面板连动画一起重放一遍，看着像闪一下）；
 * - 不同锚点：先关旧的，避免两个面板叠在同一位置、两层 box-shadow 叠出更深的阴影。
 */
let activeClose: (() => void) | null = null;
let activeAnchor: HTMLElement | null = null;

export function openColorPicker(options: ColorPickerOptions): void {
  if (activeClose && activeAnchor === options.anchor) return;
  activeClose?.();
  ensureStyle();

  const panel = document.createElement('div');
  panel.className = PANEL_CLASS;
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', options.title);

  let hue = 0;
  let chroma = 0;
  let tone = 0;
  let value = options.value;

  const hexRow = document.createElement('label');
  hexRow.className = `${PANEL_CLASS}__hex`;
  const hexMain = document.createElement('span');
  hexMain.className = `${PANEL_CLASS}__hex-main`;
  const hexTitle = document.createElement('span');
  hexTitle.className = `${PANEL_CLASS}__hex-title`;
  hexTitle.textContent = options.title;
  /* hex 可直接编辑；圆形色块里放原生 <input type="color">，保留浏览器自己的取色器。 */
  const hexValue = document.createElement('input');
  hexValue.type = 'text';
  hexValue.spellcheck = false;
  hexValue.className = `${PANEL_CLASS}__hex-value`;
  hexMain.append(hexTitle, hexValue);

  const hexSwatch = document.createElement('span');
  hexSwatch.className = `${PANEL_CLASS}__hex-swatch`;
  const colorInput = document.createElement('input');
  colorInput.type = 'color';
  hexSwatch.append(colorInput);
  hexRow.append(hexMain, hexSwatch);

  const sliders = document.createElement('div');
  sliders.className = `${PANEL_CLASS}__sliders`;
  const hueRow = buildSlider(options.t('settings.color.hue'), 360);
  const chromaRow = buildSlider(options.t('settings.color.chroma'), 150);
  const toneRow = buildSlider(options.t('settings.color.tone'), 100);
  sliders.append(hueRow.row, chromaRow.row, toneRow.row);

  /* HCT 三条滑杆下面再给一条色板条：点/拖直接改色相，和原生取色器里那条一致。 */
  const hueStrip = document.createElement('div');
  hueStrip.className = `${PANEL_CLASS}__hue-strip`;
  const hueThumb = document.createElement('span');
  hueThumb.className = `${PANEL_CLASS}__hue-thumb`;
  hueStrip.append(hueThumb);
  sliders.append(hueStrip);

  const paint = (notify: boolean, exact?: string) => {
    paintSlider(hueRow, hue);
    paintSlider(chromaRow, chroma);
    paintSlider(toneRow, tone);

    // 滑杆会经过 HCT 取整，只有没给精确色值时才反推；否则重置会丢掉原始 hex。
    value = exact ?? hexFromHct(hue, chroma, tone);
    if (hexValue.value !== value) hexValue.value = value;
    colorInput.value = value;
    hueThumb.style.left = `${(hue / 360) * 100}%`;

    if (notify) options.onChange(value);
  };

  const apply = (next: string, notify: boolean) => {
    const hct = Hct.fromInt(argbFromHex(next));
    hue = Math.round(hct.hue);
    chroma = Math.round(hct.chroma);
    tone = Math.round(hct.tone);
    value = next;
    paint(notify, next);
  };

  const onSlider = () => {
    hue = Number(hueRow.input.value);
    chroma = Number(chromaRow.input.value);
    tone = Number(toneRow.input.value);
    paint(true);
  };

  const pickHue = (event: PointerEvent) => {
    const rect = hueStrip.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    hue = Math.round(ratio * 360);
    paint(true);
  };
  hueStrip.addEventListener('pointerdown', (event) => {
    hueStrip.setPointerCapture(event.pointerId);
    pickHue(event);
  });
  hueStrip.addEventListener('pointermove', (event) => {
    if (hueStrip.hasPointerCapture(event.pointerId)) pickHue(event);
  });

  hueRow.input.addEventListener('input', onSlider);
  chromaRow.input.addEventListener('input', onSlider);
  toneRow.input.addEventListener('input', onSlider);

  const commitHex = () => {
    const next = hexValue.value.trim().toLowerCase();
    if (isHexColor(next)) apply(next, true);
    else hexValue.value = value;
  };
  hexValue.addEventListener('change', commitHex);
  hexValue.addEventListener('blur', commitHex);

  colorInput.addEventListener('input', () => {
    const next = colorInput.value.toLowerCase();
    if (isHexColor(next)) apply(next, true);
  });

  const actions = document.createElement('div');
  actions.className = `${PANEL_CLASS}__actions`;

  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'b3-button b3-button--text';
  reset.textContent = options.t('settings.reset');
  reset.addEventListener('click', () => apply(options.defaultValue, true));

  const spacer = document.createElement('span');
  spacer.className = 'fn__flex-1';

  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'b3-button';
  done.textContent = options.t('settings.color.confirm');

  actions.append(reset, spacer, done);
  panel.append(hexRow, sliders, actions);

  document.body.append(panel);
  syncLayer(panel);
  positionPanel(panel, options.anchor);

  let closed = false;
  const close = () => {
    if (activeClose === close) {
      activeClose = null;
      activeAnchor = null;
    }
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    if (closed) return;
    closed = true;
    /* 面板是自己建的，退场动画可以自己演完再摘节点。 */
    panel.classList.add(`${PANEL_CLASS}--closing`);
    panel.addEventListener('animationend', () => panel.remove(), { once: true });
    /* 动画被 prefers-reduced-motion 关掉时不会有 animationend，兜一个定时。 */
    window.setTimeout(() => panel.remove(), 200);
  };
  activeClose = close;
  activeAnchor = options.anchor;

  const onOutside = (event: PointerEvent) => {
    const target = event.target;
    if (target instanceof Node && (panel.contains(target) || options.anchor.contains(target))) return;
    close();
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      close();
    }
  };

  const onResize = () => positionPanel(panel, options.anchor);

  done.addEventListener('click', close);
  document.addEventListener('pointerdown', onOutside, true);
  document.addEventListener('keydown', onKey, true);
  window.addEventListener('resize', onResize);

  apply(options.value, false);
}
