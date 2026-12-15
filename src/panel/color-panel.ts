import { Hct, argbFromHex, hexFromArgb } from '@material/material-color-utilities';
import { reducedMotion } from '../features/motion';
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
  max-width: calc(100vw - 16px);
  max-height: calc(100dvh - 16px);
  overflow: auto;
  box-sizing: border-box;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  /* 外角 32 = 组首/组尾的 20dp（list item 规定）+ 12px 内距，两条弧同心。
     32（extra-large-increased）和 20（large-increased）都在 M3 形状刻度上，
     改内距时这里要跟着加，否则同心关系就断了。 */
  border-radius: 32px;
  /* 与设置弹窗的 .config__panel 同色：读主题声明的 --ts-color-panel-background
     （surface-container）。宿主没有暴露这一档，--b3-menu-background 是
     container-low，比面板浅一档，明暗都对不上，所以只作兜底。 */
  background: var(--ts-color-panel-background, var(--b3-menu-background, var(--b3-theme-surface)));
  /* 对齐 M3 menu：无描边 + elevation level2。
     阴影优先读主题声明的 --ts-color-panel-shadow（主题在 token 层别名到契约层的
     shadow-level2，和 .b3-menu 同源）；主题没声明时回落到同一套 level2 配方。
     不要从 --b3-theme-on-background 混色——那个值暗色是近白色，阴影会变成发光。 */
  border: 0;
  box-shadow: var(--ts-color-panel-shadow, 0 1px 2px 0 color-mix(in oklab, black 30%, transparent), 0 2px 6px 2px color-mix(in oklab, black 15%, transparent));
  font-size: 13px;
  color: var(--b3-theme-on-background);
  /* M3 Expressive 弹簧进场：spatial 管缩放（可过冲）420ms，effects 管淡入 149ms。 */
  animation:
    theme-settings-panel-scale 420ms linear(0, 0.0425, 0.137, 0.2759, 0.4154, 0.5675, 0.695, 0.8163, 0.9065, 0.983, 1.033, 1.0688, 1.0867, 1.0937, 1.0916, 1.0828, 1.0713, 1.0569, 1.0437, 1.0301, 1.0193, 1.0094, 1.0023, 0.9971, 0.9933, 0.9911, 0.9903, 0.9903, 0.991, 0.9921, 0.9933, 0.9947, 0.9959, 0.9971, 0.998, 0.9987, 0.9993, 0.9997, 0.9999, 1, 1),
    theme-settings-panel-fade 149ms linear(0, 0.0259, 0.0703, 0.1484, 0.2368, 0.3273, 0.3934, 0.4765, 0.5523, 0.62, 0.6654, 0.719, 0.7653, 0.7955, 0.8304, 0.8599, 0.8846, 0.9005, 0.9185, 0.9334, 0.9458, 0.9536, 0.9624, 0.9696, 0.9741, 0.9792, 0.9834, 0.9867, 0.9889, 0.9912, 0.9931, 0.9943, 0.9956, 0.9967, 0.9975, 0.9981, 0.9986, 0.9991, 0.9995, 0.9997, 1);
  transform-origin: top left;
}
/* 对齐 material-web theme-changer 的 #hex：标签 + 48px 圆形取色器。 */
/* 两块内容按 config item（M3 segmented list）组织：2px 间隙、组首组尾 20dp 外角、
 * 中间 4dp 内角、16/12 内距；卡片底色与列表项同源（--b3-theme-background）。 */
.${PANEL_CLASS}__list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.${PANEL_CLASS}__hex {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-radius: 20px 20px 4px 4px;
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
  gap: 24px;
  padding: 12px 16px;
  border-radius: 4px;
  background: var(--b3-theme-background);
}
.${PANEL_CLASS}__slider {
  display: grid;
  grid-template-columns: 1fr auto;
  row-gap: 8px;
}
.${PANEL_CLASS}__slider-name {
  font-size: 12px;
  color: var(--b3-theme-on-surface-variant);
}
.${PANEL_CLASS}__slider .config-range__desktop,
.${PANEL_CLASS}__spectrum {
  grid-column: 1 / -1;
}
.${PANEL_CLASS}__slider .config-range__desktop,
.${PANEL_CLASS}__slider input {
  width: 100%;
  min-width: 0;
}
.${PANEL_CLASS}__spectrum {
  box-sizing: border-box;
  height: 24px;
  border: 1px solid currentColor;
  border-radius: 12px;
}
.${PANEL_CLASS}__slider-value {
  font-size: 12px;
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--b3-theme-on-surface-variant);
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
/* 按钮行也作为列表的第三项：和上面两块同样的卡片、同样的内距，组尾 20dp 外角。 */
.${PANEL_CLASS}__actions {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 12px 16px;
  border-radius: 4px 4px 20px 20px;
  background: var(--b3-theme-background);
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
  spectrum: HTMLElement;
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
  input.step = '0.1';

  const value = document.createElement('span');
  value.className = `${PANEL_CLASS}__slider-value`;

  const spectrum = document.createElement('span');
  spectrum.className = `${PANEL_CLASS}__spectrum`;
  spectrum.setAttribute('aria-hidden', 'true');
  valueBox.append(input);
  row.append(name, value, valueBox, spectrum);
  return { row, input, valueBox, value, spectrum };
}

function spectrumGradient(sample: (ratio: number) => string): string {
  const stops = Array.from({ length: 101 }, (_, i) => sample(i / 100));
  return `linear-gradient(to right, ${stops.join(',')})`;
}

/**
 * 程序化改 value 不会触发 input 事件，滑块的装饰 thumb 会停在旧位置；
 * 补一个 change 让滑块 feature 重新同步（取色器和重置都走这条路径）。
 */
function paintSlider(slider: Slider, next: number): void {
  const text = String(Math.round(next * 10) / 10);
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
let active: { anchor: HTMLElement | null; dispose(): void } | undefined;

export function disposeColorPicker(): void {
  active?.dispose();
}

export function openColorPicker(options: ColorPickerOptions): void {
  if (active?.anchor === options.anchor) return;
  disposeColorPicker();
  ensureStyle();

  const panel = document.createElement('div');
  panel.className = PANEL_CLASS;
  panel.setAttribute('role', 'dialog');
  panel.tabIndex = -1;
  if (reducedMotion()) panel.style.animation = 'none';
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

  // Material Web 的色谱独立于轨道进度。固定中间明度，深色种子也能看清色相和彩度。
  hueRow.spectrum.style.backgroundImage = spectrumGradient((ratio) => hexFromHct(ratio * 360, 100, 50));
  toneRow.spectrum.style.backgroundImage = spectrumGradient((ratio) => hexFromHct(0, 0, ratio * 100));
  let spectrumHue: number | undefined;
  const paint = (notify: boolean, exact?: string) => {
    paintSlider(hueRow, hue);
    paintSlider(chromaRow, chroma);
    paintSlider(toneRow, tone);
    value = exact ?? hexFromHct(hue, chroma, tone);
    const currentHue = Hct.fromInt(argbFromHex(value)).hue;
    if (spectrumHue !== currentHue) {
      chromaRow.spectrum.style.backgroundImage = spectrumGradient((ratio) => hexFromHct(currentHue, ratio * 150, 50));
      spectrumHue = currentHue;
    }
    if (hexValue.value !== value) hexValue.value = value;
    colorInput.value = value;

    if (notify) options.onChange(value);
  };

  const apply = (next: string, notify: boolean) => {
    const hct = Hct.fromInt(argbFromHex(next));
    hue = hct.hue;
    chroma = hct.chroma;
    tone = hct.tone;
    paint(notify, next);
  };

  // range 的步长会量化输入，未拖动的分量保留原始精度。
  const onSlider = (event: Event) => {
    if (event.target === hueRow.input) hue = hueRow.input.valueAsNumber;
    if (event.target === chromaRow.input) chroma = chromaRow.input.valueAsNumber;
    if (event.target === toneRow.input) tone = toneRow.input.valueAsNumber;
    paint(true);
  };

  hueRow.input.addEventListener('input', onSlider);
  chromaRow.input.addEventListener('input', onSlider);
  toneRow.input.addEventListener('input', onSlider);

  const commitHex = () => {
    const next = hexValue.value.trim().toLowerCase();
    if (next !== value && isHexColor(next)) apply(next, true);
    else hexValue.value = value;
  };
  hexValue.addEventListener('input', () => {
    const next = hexValue.value.trim().toLowerCase();
    if (next !== value && isHexColor(next)) apply(next, true);
  });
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
  const list = document.createElement('div');
  list.className = `${PANEL_CLASS}__list`;
  list.append(hexRow, sliders, actions);

  panel.append(list);

  document.body.append(panel);
  syncLayer(panel);
  positionPanel(panel, options.anchor);

  const events = new AbortController();
  let timer: number | undefined;
  const dispose = () => {
    events.abort();
    window.clearTimeout(timer);
    panel.remove();
    if (active?.dispose === dispose) {
      active = undefined;
      document.getElementById(STYLE_ID)?.remove();
    }
  };
  active = { anchor: options.anchor, dispose };

  const close = (returnFocus: boolean) => {
    if (events.signal.aborted) return;
    events.abort();
    if (active) active.anchor = null;
    if (returnFocus) options.anchor.focus({ preventScroll: true });
    if (reducedMotion()) return dispose();
    panel.inert = true;
    panel.classList.add(PANEL_CLASS + '--closing');
    panel.addEventListener('animationend', (event) => {
      if (event.target === panel && event.animationName === 'theme-settings-panel-exit-fade') dispose();
    });
    timer = window.setTimeout(dispose, 200);
  };

  const capture = { capture: true, signal: events.signal };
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
