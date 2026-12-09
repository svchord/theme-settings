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
  width: 48px;
  height: 48px;
  flex: none;
  border-radius: 50%;
  border: 1px solid var(--b3-border-color);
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
  /* 用可编辑的 hex 输入框代替原生 <input type="color">：后者弹的是浏览器/系统取色器，
     里面带「红色通道 / 绿色通道 / 蓝色通道」这类原生控件文案，和这套面板不是一套语言。 */
  const hexValue = document.createElement('input');
  hexValue.type = 'text';
  hexValue.spellcheck = false;
  hexValue.className = `${PANEL_CLASS}__hex-value`;
  hexMain.append(hexTitle, hexValue);

  const hexSwatch = document.createElement('span');
  hexSwatch.className = `${PANEL_CLASS}__hex-swatch`;
  hexRow.append(hexMain, hexSwatch);

  const sliders = document.createElement('div');
  sliders.className = `${PANEL_CLASS}__sliders`;
  const hueRow = buildSlider(options.t('settings.color.hue'), 360);
  const chromaRow = buildSlider(options.t('settings.color.chroma'), 150);
  const toneRow = buildSlider(options.t('settings.color.tone'), 100);
  sliders.append(hueRow.row, chromaRow.row, toneRow.row);

  const paint = (notify: boolean, exact?: string) => {
    paintSlider(hueRow, hue);
    paintSlider(chromaRow, chroma);
    paintSlider(toneRow, tone);

    // 滑杆会经过 HCT 取整，只有没给精确色值时才反推；否则重置会丢掉原始 hex。
    value = exact ?? hexFromHct(hue, chroma, tone);
    if (hexValue.value !== value) hexValue.value = value;
    hexSwatch.style.backgroundColor = value;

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

  const close = () => {
    if (activeClose === close) {
      activeClose = null;
      activeAnchor = null;
    }
    panel.remove();
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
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
