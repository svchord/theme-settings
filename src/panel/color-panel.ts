import { bindSchemeMenu, paintSchemeMenu } from './scheme-menu';
import { clamp, disposePicker, mountPicker, pickerFor, positionPanel, releasePicker } from './picker-popup';
import STYLE_TEXT from './color-panel.scss?inline';
import { Hct, argbFromHex, hexFromArgb } from '@material/material-color-utilities';
import { motionFrame, motionTiming, reducedMotion, startFrom } from '../features/motion';
import { m3SchemeRoles, onSeedTextColor, type M3SchemeRoles } from '../features/m3-palette';
import { isHexColor } from '../config/util';
import { insertStyle } from '../lifecycle';

export interface ColorPickerSchemePicker {
  title: string;
  options: Array<{ value: string; label: string; group?: string }>;
  onChange(value: string): void;
}

export interface ColorPickerOptions {
  title: string;
  value: string;
  defaultValue: string;
  schemePicker?: ColorPickerSchemePicker;
  readScheme?():
    | {
        value: string;
        hidden?: boolean;
        disabled?: boolean;
        disabledReason?: string;
        locked?: boolean;
        lockedReason?: string;
      }
    | undefined;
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

const LOCK_ICON =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 17q.825 0 1.413-.587T14 15q0-.825-.587-1.412T12 13q-.825 0-1.412.588T10 15q0 .825.588 1.413T12 17m-6-6v-3q0-2.5 1.75-4.25T12 2t4.25 1.75T18 8v3h1q.825 0 1.413.588T21 13v6q0 .825-.587 1.413T19 21H5q-.825 0-1.412-.587T3 19v-6q0-.825.588-1.412T5 11zm2 0h8V8q0-1.65-1.175-2.825T12 4T9.175 5.175T8 8z"/></svg>';
const PALETTE_ICON =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 22q-2.05 0-3.875-.788t-3.187-2.15t-2.15-3.187T2 12q0-2.075.813-3.9t2.2-3.175T8.25 2.788T12.2 2q2 0 3.775.688t3.113 1.9t2.125 2.875T22 11.05q0 2.875-1.75 4.413T16 17h-1.85q-.225 0-.312.125t-.088.275q0 .3.375.863t.375 1.287q0 1.25-.687 1.85T12 22m-4.425-9.425Q8 12.15 8 11.5t-.425-1.075T6.5 10t-1.075.425T5 11.5t.425 1.075T6.5 13t1.075-.425m3-4Q11 8.15 11 7.5t-.425-1.075T9.5 6t-1.075.425T8 7.5t.425 1.075T9.5 9t1.075-.425m5 0Q16 8.15 16 7.5t-.425-1.075T14.5 6t-1.075.425T13 7.5t.425 1.075T14.5 9t1.075-.425m3 4Q19 12.15 19 11.5t-.425-1.075T17.5 10t-1.075.425T16 11.5t.425 1.075T17.5 13t1.075-.425"/></svg>';
const CHEVRON_ICON =
  '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.4 8.6 12 13.2l4.6-4.6L18 10l-6 6-6-6z"/></svg>';
// 2025 四变体只读种子色相；规范化 hex 只作色相载体，固定彩度/明度避免灰白黑色相漂移。
const HUE_SEED_CHROMA = 60;
const HUE_SEED_TONE = 50;
const ACHROMATIC_THRESHOLD = 4;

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

export function openColorPicker(options: ColorPickerOptions): void {
  const previous = pickerFor(options.anchor)?.panel;
  if (previous && !previous.inert) return;
  const frame = previous && motionFrame(previous);
  disposePicker();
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

  const hueOnly = Boolean(options.schemePicker);
  if (hueOnly) panel.dataset.hueOnly = 'true';
  const seedLabel = text('settings.color.seed', 'Seed color');
  let schemeValue = '';
  let locked = false;
  let value = '';
  let committed = '';
  let hue = 0;
  let chroma = 0;
  let tone = 0;

  const hero = document.createElement('div');
  hero.className = `${PANEL_CLASS}__hero`;
  const heroTxt = document.createElement('div');
  heroTxt.className = `${PANEL_CLASS}__hero-txt`;
  const heroLabel = document.createElement('span');
  heroLabel.className = `${PANEL_CLASS}__hero-label`;
  heroLabel.textContent = hueOnly ? seedLabel : options.title;
  const heroHue = document.createElement('span');
  heroHue.className = `${PANEL_CLASS}__hero-hue`;
  const hexText = document.createElement('span');
  hexText.className = `${PANEL_CLASS}__hero-hex`;
  heroTxt.append(heroLabel, heroHue, hexText);

  const heroIcon = document.createElement('div');
  heroIcon.className = `${PANEL_CLASS}__hero-icon`;
  heroIcon.setAttribute('aria-hidden', 'true');

  const customLabel = text('settings.color.custom', 'Custom color');
  const colorInput = document.createElement('input');
  colorInput.type = 'color';
  colorInput.className = `${PANEL_CLASS}__color-input`;
  colorInput.setAttribute('aria-label', customLabel);
  colorInput.title = customLabel;
  hero.append(heroTxt, heroIcon, colorInput);

  let schemeSection: HTMLElement | null = null;
  let schemeTrigger: HTMLButtonElement | null = null;
  let schemeValueEl: HTMLSpanElement | null = null;
  let schemeHint: HTMLElement | null = null;
  if (options.schemePicker) {
    const sp = options.schemePicker;
    schemeSection = document.createElement('div');
    schemeSection.className = `${PANEL_CLASS}__scheme-section`;
    schemeTrigger = document.createElement('button');
    schemeTrigger.type = 'button';
    schemeTrigger.className = `${PANEL_CLASS}__select-trigger`;
    schemeTrigger.dataset.schemeTrigger = '';
    schemeTrigger.setAttribute('aria-haspopup', 'listbox');
    schemeTrigger.setAttribute('aria-expanded', 'false');
    const textWrap = document.createElement('span');
    textWrap.className = `${PANEL_CLASS}__select-text`;
    const schemeTitle = document.createElement('span');
    schemeTitle.className = `${PANEL_CLASS}__select-label`;
    schemeTitle.id = `${PANEL_CLASS}-scheme-label`;
    schemeTitle.textContent = sp.title;
    schemeValueEl = document.createElement('span');
    schemeValueEl.className = `${PANEL_CLASS}__select-value`;
    schemeValueEl.id = `${PANEL_CLASS}-scheme-value`;
    textWrap.append(schemeTitle, schemeValueEl);
    const arrow = document.createElement('span');
    arrow.className = `${PANEL_CLASS}__select-arrow`;
    arrow.setAttribute('aria-hidden', 'true');
    arrow.innerHTML = CHEVRON_ICON;
    schemeTrigger.append(textWrap, arrow);
    schemeTrigger.setAttribute('aria-labelledby', `${schemeTitle.id} ${schemeValueEl.id}`);
    schemeHint = document.createElement('div');
    schemeHint.className = `${PANEL_CLASS}__hint`;
    schemeHint.classList.add('fn__none');
    schemeSection.append(schemeTrigger, schemeHint);
  }

  const syncSchemeTrigger = () => {
    if (!schemeValueEl || !options.schemePicker) return;
    const current = options.schemePicker.options.find((option) => option.value === schemeValue);
    const label = current?.label ?? schemeValue;
    if (schemeValueEl.textContent !== label) schemeValueEl.textContent = label;
    if (schemeTrigger) schemeTrigger.title = label;
  };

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
  const chromaRow = hueOnly ? undefined : buildSlider(options.t('settings.color.chroma'), 150, '');
  const toneRow = hueOnly ? undefined : buildSlider(options.t('settings.color.tone'), 100, '');
  const sliderRows = [hueRow, ...(chromaRow ? [chromaRow] : []), ...(toneRow ? [toneRow] : [])];
  const onSlider = (event: Event) => {
    if (locked) return;
    if (event.target === hueRow.input) hue = hueRow.input.valueAsNumber;
    if (chromaRow && event.target === chromaRow.input) chroma = chromaRow.input.valueAsNumber;
    if (toneRow && event.target === toneRow.input) tone = toneRow.input.valueAsNumber;
    value = hueOnly ? hexFromHct(hue, HUE_SEED_CHROMA, HUE_SEED_TONE) : hexFromHct(hue, chroma, tone);
    paint();
    if (activePointerId === null) commit();
  };
  for (const row of sliderRows) row.input.addEventListener('input', onSlider);
  sliders.append(...sliderRows.map((row) => row.row));

  const actions = document.createElement('div');
  actions.className = `${PANEL_CLASS}__actions`;

  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'b3-button b3-button--text';
  reset.textContent = options.t('settings.reset');
  reset.addEventListener('click', () => selectColor(options.defaultValue));

  const done = document.createElement('button');
  done.type = 'button';
  done.className = 'b3-button';
  done.textContent = options.t('settings.color.confirm');

  actions.append(reset, done);
  if (schemeSection) panel.append(schemeSection);
  panel.append(hero);
  if (schemeSection) {
    // 内嵌风格：先选方案，再调种子色（Hero + 滑杆），最后看角色预览。
    panel.append(sliders, swatchRow);
  } else {
    panel.append(swatchRow, sliders);
  }
  panel.append(actions);

  let previewKey = '';
  let copyTimer: number | undefined;
  let copied: (typeof cardEntries)[number] | undefined;
  let lastHeroBg = '';
  let lastHeroFg = '';
  let activePointerId: number | null = null;

  const restoreCardHex = () => {
    if (!copied) return;
    window.clearTimeout(copyTimer);
    copied.hexEl.textContent = copied.hexText;
    delete copied.card.dataset.copied;
    copied.card.setAttribute('aria-label', `${copied.label} ${copied.hexText}`);
    copied = undefined;
  };

  const syncLockUi = (reason: string) => {
    if (panel.dataset.locked !== String(locked)) {
      panel.dataset.locked = String(locked);
      heroIcon.innerHTML = locked ? LOCK_ICON : PALETTE_ICON;
      swatchRow.hidden = locked;
      sliders.hidden = locked;
      colorInput.disabled = locked;
      for (const entry of cardEntries) entry.card.disabled = locked;
      for (const row of sliderRows) row.input.disabled = locked;
    }
    if (schemeHint) {
      if (schemeHint.textContent !== reason) schemeHint.textContent = reason;
      schemeHint.classList.toggle('fn__none', !reason);
    }
  };

  let roles: M3SchemeRoles;

  const paintPreview = () => {
    const dark = document.documentElement.getAttribute('data-theme-mode') === 'dark';
    const variant = schemeValue || undefined;
    const nextPreviewKey = [value, schemeValue, dark].join('|');
    if (nextPreviewKey === previewKey) return;
    roles = m3SchemeRoles(value, variant, dark);
    if (menu?.element) paintSchemeMenu(menu.element, roles);
    if (locked) {
      previewKey = '';
      return;
    }
    restoreCardHex();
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
    entry.card.addEventListener('click', async () => {
      restoreCardHex();
      const hex = entry.hexText;
      if (!navigator.clipboard) return;
      try {
        await navigator.clipboard.writeText(hex);
      } catch {
        return;
      }
      if (events.signal.aborted || locked || hex !== entry.hexText) return;
      restoreCardHex();
      copied = entry;
      entry.hexEl.textContent = copiedLabel;
      entry.card.dataset.copied = 'true';
      entry.card.setAttribute('aria-label', `${entry.label} ${copiedLabel}`);
      copyTimer = window.setTimeout(restoreCardHex, 1000);
    });
  }

  // 拖动只更新本地预览，松手再换全局调色板，避免每帧触发整页布局。
  const commit = () => {
    if (locked || value === committed) return;
    committed = value;
    options.onChange(value);
  };

  const paint = () => {
    if (hueOnly) {
      const hueLabel = `${Math.round(hue)}°`;
      if (heroHue.textContent !== hueLabel) heroHue.textContent = hueLabel;
    }
    if (hexText.textContent !== value) hexText.textContent = value;
    if (locked) {
      if (lastHeroBg !== '') {
        hero.style.backgroundColor = '';
        lastHeroBg = '';
      }
      if (lastHeroFg !== '') {
        hero.style.color = '';
        lastHeroFg = '';
      }
    } else {
      paintSlider(hueRow, hue);
      if (chromaRow) paintSlider(chromaRow, chroma);
      if (toneRow) paintSlider(toneRow, tone);
      if (lastHeroBg !== value) {
        hero.style.backgroundColor = value;
        lastHeroBg = value;
      }
      const heroFg = onSeedTextColor(value);
      if (lastHeroFg !== heroFg) {
        hero.style.color = heroFg;
        lastHeroFg = heroFg;
      }
    }
    if (colorInput.value !== value) colorInput.value = value;

    const isDefault = value.toLowerCase() === options.defaultValue.toLowerCase();
    const disableReset = locked || isDefault;
    if (reset.disabled !== disableReset) reset.disabled = disableReset;

    paintPreview();
  };

  const showColor = (next: string) => {
    value = next.toLowerCase();
    const hct = Hct.fromInt(argbFromHex(value));
    hue = hct.hue;
    chroma = hct.chroma;
    tone = hct.tone;
    paint();
  };

  const selectColor = (next: string) => {
    if (locked) return;
    showColor(next);
    commit();
  };

  colorInput.addEventListener('input', () => {
    if (locked) return;
    const next = colorInput.value.toLowerCase();
    if (!isHexColor(next)) return;
    if (!hueOnly) {
      selectColor(next);
      return;
    }
    const hct = Hct.fromInt(argbFromHex(next));
    // 白、黑、灰没有稳定色相；忽略这次取色，避免 8-bit 量化把色相甩到青绿或红色。
    if (hct.chroma < ACHROMATIC_THRESHOLD) {
      if (colorInput.value !== value) colorInput.value = value;
      return;
    }
    hue = clamp(Math.round(hct.hue), 0, 360);
    selectColor(hexFromHct(hue, HUE_SEED_CHROMA, HUE_SEED_TONE));
  });

  const menu =
    schemeTrigger && options.schemePicker
      ? bindSchemeMenu(schemeTrigger, options.schemePicker, () => ({ schemeValue, roles }))
      : undefined;

  const sync = (next: string) => {
    if (events.signal.aborted) return;
    const state = options.readScheme?.();
    const scheme = state?.value ?? '';
    const reason = [state?.disabledReason, state?.lockedReason].filter(Boolean).join(' ');
    const lockChanged = locked !== !!state?.locked;
    const layoutChanged =
      lockChanged ||
      (schemeTrigger && (schemeTrigger.hidden !== !!state?.hidden || schemeHint?.textContent !== reason));
    if (scheme !== schemeValue || state?.hidden || state?.disabled) menu?.close(false);
    schemeValue = scheme;
    locked = !!state?.locked;
    syncLockUi(reason);
    if (schemeTrigger) {
      schemeTrigger.hidden = !!state?.hidden;
      schemeTrigger.disabled = !!state?.disabled;
      syncSchemeTrigger();
      if (state?.disabledReason) schemeTrigger.title = state.disabledReason;
    }
    // 只切换动态风格时用拖动中的色相重绘。外部换色或强制锁定时以新值为准。
    if (lockChanged || next.toLowerCase() !== committed) {
      menu?.close(false);
      if (locked) activePointerId = null;
      committed = next.toLowerCase();
      showColor(committed);
    } else {
      paintPreview();
    }
    if (layoutChanged && panel.isConnected) positionPanel(panel, options.anchor);
  };

  const events = new AbortController();
  let timer: number | undefined;
  const stop = () => {
    if (events.signal.aborted) return;
    activePointerId = null;
    events.abort();
    menu?.close(false);
    window.clearTimeout(copyTimer);
  };
  const dispose = () => {
    stop();
    window.clearTimeout(timer);
    releasePicker(panel);
    styleHandle.dispose();
  };

  const close = (returnFocus: boolean) => {
    if (events.signal.aborted) return;
    stop();
    commit();
    if (!panel.isConnected) return;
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
  const endDragSession = (event: Event) => {
    if (activePointerId === null || ('pointerId' in event && activePointerId !== event.pointerId)) return;
    activePointerId = null;
    commit();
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
  sync(isHexColor(options.value) ? options.value : options.defaultValue);
  mountPicker({ anchor: options.anchor, panel, commit, dispose, sync }, events.signal, close, menu);
}
