import { disposePicker, pickerFor, mountPicker, releasePicker } from './picker-popup';
import STYLE_TEXT from './swatch-color.scss?inline';
import { isHexColor } from '../config/util';
import { insertStyle } from '../lifecycle';

export interface SwatchColorPickerOptions {
  title: string;
  value: string;
  defaultValue: string;
  labels: {
    primary: string;
    custom: string;
    presets: string[];
  };
  anchor: HTMLElement;
  onChange(value: string): void;
}

const PANEL_CLASS = 'theme-settings-swatch';
const STYLE_ID = 'theme-settings-swatch-style';

const PRESET_HEXES = ['#3575f0', '#8a56e8', '#d93d8b', '#e86a17', '#1f9d63', '#de3b40'];

let swatchCanvasCtx: CanvasRenderingContext2D | null | undefined;

/** 把解析后的主色画进 1×1 canvas 读回 sRGB 字节，兼容 oklch / var() 链转成 input 可用的 hex。 */
export function themePrimaryHex(): string {
  const fallback = '#3575f0';
  try {
    const probe = document.createElement('span');
    probe.style.cssText = 'display:none;color:var(--b3-theme-primary)';
    (document.body || document.documentElement).append(probe);
    const resolved = getComputedStyle(probe).color;
    probe.remove();
    swatchCanvasCtx ??= document.createElement('canvas').getContext('2d');
    const ctx = swatchCanvasCtx;
    if (!ctx || !resolved) return fallback;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = resolved;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  } catch {
    return fallback;
  }
}

/** 紧凑单色色板：主色/预设色点即点即用，下方自定义 hex 或原生取色；无「确定」按钮。 */
export function openSwatchColorPicker(options: SwatchColorPickerOptions): void {
  if (pickerFor(options.anchor)) return;
  disposePicker();
  const styleHandle = insertStyle(STYLE_ID, STYLE_TEXT);

  const panel = document.createElement('div');
  panel.className = PANEL_CLASS;
  panel.setAttribute('role', 'dialog');
  panel.tabIndex = -1;
  panel.setAttribute('aria-label', options.title);
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) panel.style.animation = 'none';

  let current = options.value;

  const dotButtons: Array<{ button: HTMLButtonElement; value: string }> = [];
  const dotRow = document.createElement('div');
  dotRow.className = `${PANEL_CLASS}__dots`;

  const followTheme = options.defaultValue === 'theme';
  const dotSpecs = [
    {
      value: options.defaultValue,
      label: options.labels.primary,
      bg: followTheme ? 'var(--b3-theme-primary)' : options.defaultValue,
    },
  ];
  PRESET_HEXES.forEach((hex, index) => {
    if (hex === options.defaultValue.toLowerCase()) return;
    dotSpecs.push({ value: hex, label: options.labels.presets[index] ?? hex, bg: hex });
  });

  for (const spec of dotSpecs) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `${PANEL_CLASS}__dot`;
    button.style.background = spec.bg;
    button.setAttribute('aria-label', spec.label);
    button.title = spec.label;
    button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
    button.addEventListener('click', () => select(spec.value));
    dotRow.append(button);
    dotButtons.push({ button, value: spec.value });
  }

  const divider = document.createElement('div');
  divider.className = `${PANEL_CLASS}__divider`;

  const customRow = document.createElement('div');
  customRow.className = `${PANEL_CLASS}__custom`;
  const label = document.createElement('span');
  label.className = `${PANEL_CLASS}__label`;
  label.textContent = options.labels.custom;

  const hexInput = document.createElement('input');
  hexInput.type = 'text';
  hexInput.spellcheck = false;
  hexInput.className = `${PANEL_CLASS}__hex`;
  hexInput.setAttribute('aria-label', options.labels.custom);

  const pickerWrap = document.createElement('div');
  pickerWrap.className = `${PANEL_CLASS}__picker`;
  const colorInput = document.createElement('input');
  colorInput.type = 'color';
  colorInput.setAttribute('aria-label', options.labels.custom);
  pickerWrap.append(colorInput);

  customRow.append(label, hexInput, pickerWrap);
  panel.append(dotRow, divider, customRow);

  const effectiveHex = () => (isHexColor(current) ? current.toLowerCase() : themePrimaryHex());

  const paint = () => {
    let matched = false;
    for (const { button, value } of dotButtons) {
      const selected = current.toLowerCase() === value.toLowerCase();
      button.dataset.active = String(selected);
      matched ||= selected;
    }
    pickerWrap.dataset.active = String(!matched);
    const hex = effectiveHex();
    if (document.activeElement !== hexInput || isHexColor(hexInput.value)) hexInput.value = hex;
    colorInput.value = hex;
  };

  function select(next: string): void {
    if (current === next) return;
    current = next;
    paint();
    options.onChange(next);
  }

  hexInput.addEventListener('input', () => {
    const next = hexInput.value.trim().toLowerCase();
    if (isHexColor(next)) select(next);
  });
  // 展示主色的解析结果不代表用户选中了一个固定颜色。
  const restoreHex = () => {
    hexInput.value = effectiveHex();
  };
  hexInput.addEventListener('change', restoreHex);
  hexInput.addEventListener('blur', restoreHex);

  colorInput.addEventListener('input', () => {
    const next = colorInput.value.toLowerCase();
    if (isHexColor(next)) select(next);
  });

  paint();
  const events = new AbortController();
  const dispose = () => {
    events.abort();
    releasePicker(panel);
    styleHandle.dispose();
  };
  const sync = (next: string) => {
    if (current === next && next !== 'theme') return;
    current = next;
    paint();
  };
  mountPicker({ anchor: options.anchor, panel, dispose, sync }, events.signal, (returnFocus) => {
    dispose();
    if (returnFocus) options.anchor.focus({ preventScroll: true });
  });
}
