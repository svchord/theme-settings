import { isHexColor } from '../config/util';
import { insertStyle } from '../lifecycle';

export interface SwatchColorPickerOptions {
  title: string;
  value: string;
  /** 跟随主题主色等默认态的值（默认 'theme'），点主色圆点时回到这个值。 */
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

const STYLE_TEXT = `
@keyframes theme-settings-swatch-scale {
  from { scale: var(--ts-from-scale, 0.85); }
  to { scale: 1; }
}
@keyframes theme-settings-swatch-fade {
  from { opacity: var(--ts-from-opacity, 0); }
  to { opacity: 1; }
}
.${PANEL_CLASS} {
  position: fixed;
  width: 228px;
  box-sizing: border-box;
  padding: 12px;
  border: 0;
  border-radius: var(--b3-border-radius-b, 12px);
  background-color: var(--b3-menu-background, var(--b3-theme-surface));
  box-shadow: var(--ts-color-panel-shadow, 0 1px 2px 0 color-mix(in oklab, black 30%, transparent), 0 2px 6px 2px color-mix(in oklab, black 15%, transparent));
  font-size: 12px;
  color: var(--b3-theme-on-surface);
  animation:
    theme-settings-swatch-scale var(--ts-motion-fast-spatial-duration) var(--ts-from-scale-easing, var(--ts-motion-fast-spatial-easing)),
    theme-settings-swatch-fade var(--ts-motion-fast-effects);
}
.${PANEL_CLASS}__dots {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.${PANEL_CLASS}__dot {
  width: 24px;
  height: 24px;
  box-sizing: border-box;
  padding: 0;
  border: 1px solid var(--b3-border-color);
  border-radius: 50%;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: box-shadow var(--ts-motion-fast-effects), transform var(--ts-motion-fast-effects);
}
.${PANEL_CLASS}__dot:hover {
  transform: scale(1.08);
}
.${PANEL_CLASS}__dot:focus-visible {
  outline: 2px solid var(--b3-theme-primary);
  outline-offset: 3px;
}
.${PANEL_CLASS}__dot[data-active='true'] {
  border-color: transparent;
  box-shadow:
    0 0 0 2px var(--b3-menu-background, var(--b3-theme-surface)),
    0 0 0 4px var(--b3-theme-primary);
}
.${PANEL_CLASS}__dot svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: var(--b3-theme-on-primary, #fff);
  stroke-width: 2.6;
  stroke-linecap: round;
  stroke-linejoin: round;
  opacity: 0;
  pointer-events: none;
}
.${PANEL_CLASS}__dot[data-active='true'] svg {
  opacity: 1;
}
.${PANEL_CLASS}__divider {
  height: 1px;
  margin: 10px 0;
  background-color: var(--b3-theme-surface-lighter);
}
.${PANEL_CLASS}__custom {
  display: flex;
  align-items: center;
  gap: 8px;
}
.${PANEL_CLASS}__label {
  flex: none;
  color: var(--b3-theme-on-surface-variant);
}
.${PANEL_CLASS}__hex {
  flex: 1;
  min-width: 0;
  height: 28px;
  box-sizing: border-box;
  padding: 0 8px;
  border: 1px solid var(--b3-border-color);
  border-radius: 6px;
  background: var(--b3-theme-background);
  color: var(--b3-theme-on-surface);
  font-family: var(--b3-font-family-code);
  font-size: 12px;
}
.${PANEL_CLASS}__hex:focus-visible {
  outline: none;
  border-color: var(--b3-theme-primary);
}
.${PANEL_CLASS}__picker {
  position: relative;
  width: 28px;
  height: 28px;
  flex: none;
  border-radius: 50%;
  border: 1px solid var(--b3-border-color);
  overflow: hidden;
  cursor: pointer;
  box-sizing: border-box;
  transition: box-shadow var(--ts-motion-fast-effects);
}
.${PANEL_CLASS}__picker[data-active='true'] {
  border-color: transparent;
  box-shadow:
    0 0 0 2px var(--b3-menu-background, var(--b3-theme-surface)),
    0 0 0 4px var(--b3-theme-primary);
}
.${PANEL_CLASS}__picker input {
  position: absolute;
  inset: -50%;
  width: 200%;
  height: 200%;
  padding: 0;
  border: none;
  cursor: pointer;
}
`;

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

function syncLayer(panel: HTMLElement): void {
  const siyuan = window.siyuan;
  if (!siyuan || typeof siyuan.zIndex !== 'number') return;
  panel.style.zIndex = String(++siyuan.zIndex);
}

function positionPanel(panel: HTMLElement, anchor: HTMLElement): void {
  const rect = anchor.getBoundingClientRect();
  const gap = 8;
  // 与取色弹窗一致：优先在色块左侧展开并垂直居中于色块，左侧不够再右侧，窄屏居中。
  const width = panel.offsetWidth;
  const height = panel.offsetHeight;
  const left = rect.left - gap - width;
  const right = rect.right + gap;
  const fitsLeft = left >= gap;
  const fitsRight = right + width <= window.innerWidth - gap;
  const center = rect.top + rect.height / 2;
  const top = Math.round(Math.min(Math.max(gap, center - height / 2), window.innerHeight - height - gap));

  if (fitsLeft || fitsRight) {
    panel.style.left = `${Math.round(fitsLeft ? left : right)}px`;
    panel.style.top = `${top}px`;
    panel.style.transformOrigin = `${fitsLeft ? 'right' : 'left'} ${Math.round(Math.min(Math.max(0, center - top), height))}px`;
  } else {
    panel.style.left = `${Math.round((window.innerWidth - width) / 2)}px`;
    panel.style.top = `${Math.round((window.innerHeight - height) / 2)}px`;
    panel.style.transformOrigin = 'center';
  }
}

let active: { anchor: HTMLElement; dispose(): void } | undefined;

export function disposeSwatchColorPicker(): void {
  active?.dispose();
  active = undefined;
}

/** 紧凑单色色板：主色/预设色点即点即用，下方自定义 hex 或原生取色；无「确定」按钮。 */
export function openSwatchColorPicker(options: SwatchColorPickerOptions): void {
  if (active?.anchor === options.anchor) return;
  disposeSwatchColorPicker();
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

  const dotSpecs = [{ value: options.defaultValue, label: options.labels.primary, bg: 'var(--b3-theme-primary)' }];
  PRESET_HEXES.forEach((hex, index) => {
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
    const presetIndex = PRESET_HEXES.findIndex(
      (hex) => isHexColor(current) && hex.toLowerCase() === current.toLowerCase()
    );
    for (const entry of dotButtons) {
      const activeDot =
        entry.value === options.defaultValue
          ? current === options.defaultValue
          : entry.value === PRESET_HEXES[presetIndex];
      entry.button.dataset.active = activeDot ? 'true' : 'false';
    }
    pickerWrap.dataset.active = current !== options.defaultValue && presetIndex === -1 ? 'true' : 'false';
    const hex = effectiveHex();
    if (document.activeElement !== hexInput || isHexColor(hexInput.value)) hexInput.value = hex;
    colorInput.value = hex;
  };

  function select(next: string): void {
    current = next;
    paint();
    options.onChange(next);
  }

  hexInput.addEventListener('input', () => {
    const next = hexInput.value.trim().toLowerCase();
    if (isHexColor(next)) select(next);
  });
  const commitHex = () => {
    const next = hexInput.value.trim().toLowerCase();
    if (isHexColor(next)) select(next);
    else hexInput.value = effectiveHex();
  };
  hexInput.addEventListener('change', commitHex);
  hexInput.addEventListener('blur', commitHex);

  colorInput.addEventListener('input', () => {
    const next = colorInput.value.toLowerCase();
    if (isHexColor(next)) select(next);
  });

  document.body.append(panel);
  syncLayer(panel);
  positionPanel(panel, options.anchor);
  paint();

  const events = new AbortController();
  const dispose = () => {
    if (events.signal.aborted) return;
    events.abort();
    panel.remove();
    styleHandle.dispose();
    if (active?.dispose === dispose) active = undefined;
  };
  active = { anchor: options.anchor, dispose };

  const close = (returnFocus: boolean) => {
    dispose();
    if (returnFocus) options.anchor.focus({ preventScroll: true });
  };

  const capture = { capture: true, signal: events.signal };
  document.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target;
      if (target instanceof Node && (panel.contains(target) || options.anchor.contains(target))) return;
      close(false);
    },
    capture
  );
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' && event.key !== 'Tab') return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') {
        close(true);
        return;
      }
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

  panel.focus({ preventScroll: true });
}
