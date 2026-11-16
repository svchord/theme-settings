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
.${PANEL_CLASS} {
  position: fixed;
  /* 宿主设置弹窗是 z-index 19；面板必须压在它之上才可见。 */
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
  background: var(--b3-theme-background);
  border: 1px solid var(--b3-border-color);
  box-shadow: 0 2px 8px 2px color-mix(in oklab, var(--b3-theme-on-background) 15%, transparent);
  font-size: 13px;
  color: var(--b3-theme-on-background);
}
/* 对齐 material-web theme-changer 的 #hex：标签 + 48px 圆形取色器。 */
.${PANEL_CLASS}__hex {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border-radius: 16px;
  background: var(--b3-theme-surface-lighter);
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
  font-family: var(--b3-font-family-code);
  font-size: 12px;
  color: var(--b3-theme-on-surface-variant);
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
  background: var(--b3-theme-surface-lighter);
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
  accent-color: var(--b3-theme-primary);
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

function buildSlider(
  label: string,
  max: number
): {
  row: HTMLElement;
  input: HTMLInputElement;
  value: HTMLElement;
} {
  const row = document.createElement('label');
  row.className = `${PANEL_CLASS}__slider`;

  const name = document.createElement('span');
  name.className = `${PANEL_CLASS}__slider-name`;
  name.textContent = label;

  const input = document.createElement('input');
  input.type = 'range';
  input.min = '0';
  input.max = String(max);
  input.step = '1';

  const value = document.createElement('span');
  value.className = `${PANEL_CLASS}__slider-value`;

  row.append(name, input, value);
  return { row, input, value };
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
 * 不画「示例界面」——palette 是主题级、全局生效的，弹层打开时整个界面就是预览。
 */
export function openColorPicker(options: ColorPickerOptions): void {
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
  const hexValue = document.createElement('span');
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

  const paint = (notify: boolean, exact?: string) => {
    hueRow.input.value = String(hue);
    chromaRow.input.value = String(chroma);
    toneRow.input.value = String(tone);
    hueRow.value.textContent = String(hue);
    chromaRow.value.textContent = String(chroma);
    toneRow.value.textContent = String(tone);

    // 滑杆会经过 HCT 取整，只有没给精确色值时才反推；否则重置会丢掉原始 hex。
    value = exact ?? hexFromHct(hue, chroma, tone);
    hexValue.textContent = value;
    colorInput.value = value;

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
  positionPanel(panel, options.anchor);

  const close = () => {
    panel.remove();
    document.removeEventListener('pointerdown', onOutside, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
  };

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
