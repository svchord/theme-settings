import { insertStyle, toDisposable, type IDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';

const DEFAULT_SELECTOR = '.b3-button--progress-text';
const INDICATOR_CLASS = 'theme-install-progress';
const STYLE_ID = 'theme-settings-install-progress';

// 集市按钮只有 28px 高，波形按小尺寸调整，给文字留出空间。
const SIZE = 14;
const STROKE = 1.6;
const AMPLITUDE = 0.5;
const WAVELENGTH = 5.25;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/* M3 indicatorAmplitude：10% 以下和 95% 以上不出波形，避免起止端出现半个波。 */
const WAVE_MIN = 0.1;
const WAVE_MAX = 0.95;
const AMPLITUDE_MS = 500;

const STYLE_TEXT = `
.${INDICATOR_CLASS} {
  /* 主题可覆盖尺寸和间距：SVG 用 viewBox 缩放，改尺寸不会破坏波形比例。
   * 描边和振幅不暴露——它们参与路径采样，改了会和半径算不到一起。 */
  --install-progress-size: ${SIZE}px;
  --install-progress-gap: 4px;

  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: var(--install-progress-size);
  height: var(--install-progress-size);
  margin-inline-end: var(--install-progress-gap);
  pointer-events: none;
}
.${INDICATOR_CLASS} svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}
`;

const SVG_NS = 'http://www.w3.org/2000/svg';

// Compose WavyProgressIndicator 的振幅增减分别用 Standard 和 EmphasizedAccelerate。
// SVG 路径逐帧采样，先按时间反解贝塞尔横坐标才能得到实际振幅。
function amplitudeProgress(time: number, growing: boolean): number {
  if (time <= 0 || time >= 1) return Math.max(0, Math.min(1, time));
  const cubic = (t: number, a: number, b: number) => 3 * (1 - t) * t * ((1 - t) * a + t * b) + t ** 3;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 12; i++) {
    const t = (low + high) / 2;
    if (cubic(t, growing ? 0.2 : 0.3, growing ? 0 : 0.8) < time) low = t;
    else high = t;
  }
  return cubic((low + high) / 2, 0, growing ? 1 : 0.15);
}

function wavePath(ratio: number, amplitude: number, phase: number): string {
  const length = CIRCUMFERENCE * ratio;
  if (length <= 0) return '';
  const steps = Math.max(32, Math.round(length / 0.6));
  let d = '';
  for (let index = 0; index <= steps; index++) {
    const distance = (index / steps) * length;
    const angle = -Math.PI / 2 + distance / RADIUS;
    const radius = RADIUS + Math.sin((distance / WAVELENGTH - phase) * Math.PI * 2) * amplitude;
    const x = SIZE / 2 + Math.cos(angle) * radius;
    const y = SIZE / 2 + Math.sin(angle) * radius;
    d += (index ? ' L' : 'M') + x.toFixed(2) + ' ' + y.toFixed(2);
  }
  return d;
}

/** 从按钮文本「取消 42%」或内联 --b3-progress 里取进度，取不到按 0 处理。 */
function readRatio(button: HTMLElement): number {
  const inline = button.style.getPropertyValue('--b3-progress').trim();
  const fromVar = Number.parseFloat(inline);
  if (Number.isFinite(fromVar)) return Math.min(1, Math.max(0, fromVar / 100));
  const match = /(\d+(?:\.\d+)?)\s*%/.exec(button.textContent ?? '');
  if (!match) return 0;
  const value = Number.parseFloat(match[1]);
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value / 100)) : 0;
}

function mountIndicator(button: HTMLElement): IDisposable {
  const indicator = document.createElement('span');
  indicator.className = INDICATOR_CLASS;
  indicator.setAttribute('aria-hidden', 'true');

  const svg = document.createElementNS(SVG_NS, 'svg');
  /* 不写死像素宽高：交给 CSS 变量缩放，viewBox 保持逻辑坐标系，
   * 波形按比例放大缩小。 */
  svg.setAttribute('viewBox', `0 0 ${SIZE} ${SIZE}`);

  const track = document.createElementNS(SVG_NS, 'circle');
  track.setAttribute('cx', String(SIZE / 2));
  track.setAttribute('cy', String(SIZE / 2));
  track.setAttribute('r', String(RADIUS));
  track.setAttribute('fill', 'none');
  track.setAttribute('stroke', 'currentColor');
  track.setAttribute('stroke-width', String(STROKE));
  track.setAttribute('opacity', '0.28');

  const path = document.createElementNS(SVG_NS, 'path');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', String(STROKE));
  path.setAttribute('stroke-linecap', 'round');

  svg.append(track, path);
  indicator.append(svg);

  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const amplitudeFor = (ratio: number) => (ratio > WAVE_MIN && ratio < WAVE_MAX ? AMPLITUDE : 0);
  let ratio = readRatio(button);
  let target = amplitudeFor(ratio);
  let amplitude = target;
  let from = target;
  let start = 0;
  let frame = 0;

  const draw = (now: number) => {
    const progress = amplitudeProgress((now - start) / AMPLITUDE_MS, target > from);
    amplitude = progress === 1 ? target : from + (target - from) * progress;
    // 默认每秒移动一个波长。宿主可能频繁重写进度，不能在每次上报时重置相位。
    path.setAttribute('d', wavePath(ratio, amplitude, reduce?.matches ? 0 : (now % 1000) / 1000));
    frame = !reduce?.matches && (amplitude || target) ? requestAnimationFrame(draw) : 0;
  };

  const update = () => {
    // 宿主推送进度会覆盖 textContent。微任务内补回同一节点，避免首帧闪烁。
    if (indicator.parentNode !== button) button.prepend(indicator);
    ratio = readRatio(button);
    const next = amplitudeFor(ratio);
    const now = performance.now();
    if (next !== target) {
      from = amplitude;
      target = next;
      start = now;
    }
    if (reduce?.matches) from = target;
    if (frame) cancelAnimationFrame(frame);
    draw(now);
  };
  update();
  reduce?.addEventListener('change', update);
  const observer = new MutationObserver(update);
  observer.observe(button, { childList: true, attributeFilter: ['style'] });
  return toDisposable(() => {
    observer.disconnect();
    reduce?.removeEventListener('change', update);
    if (frame) cancelAnimationFrame(frame);
    indicator.remove();
  });
}

export const installProgressFeature: ThemeFeature = {
  id: 'install-progress',
  mount({ root, options, disposables }) {
    const selector =
      typeof options.selector === 'string' && options.selector.trim() ? options.selector.trim() : DEFAULT_SELECTOR;
    const tracked = new Map<HTMLElement, IDisposable>();

    const inEditor = (node: Node) =>
      selector === DEFAULT_SELECTOR && node instanceof Element && !!node.closest('.protyle-wysiwyg');
    const add = (button: HTMLElement) => {
      if (!tracked.has(button) && !inEditor(button)) tracked.set(button, mountIndicator(button));
    };
    const scan = (node: HTMLElement) => {
      if (node.matches(selector)) add(node);
      node.querySelectorAll<HTMLElement>(selector).forEach(add);
    };

    const observer = new MutationObserver((records) => {
      let needsCleanup = false;
      for (const { target, addedNodes, removedNodes, type } of records) {
        if (removedNodes.length || type === 'attributes') needsCleanup = true;
        if (inEditor(target)) continue;
        if (type === 'attributes' && target instanceof HTMLElement) {
          if (selector !== DEFAULT_SELECTOR) scan(target);
          else if (target.matches(selector)) add(target);
        }
        for (const node of addedNodes) {
          if (node instanceof HTMLElement && !node.classList.contains(INDICATOR_CLASS) && root.contains(node))
            scan(node);
        }
      }
      if (!needsCleanup) return;
      for (const [button, handle] of tracked) {
        if (root.contains(button) && button.matches(selector) && !inEditor(button)) continue;
        handle.dispose();
        tracked.delete(button);
      }
    });

    disposables.add(insertStyle(STYLE_ID, STYLE_TEXT));
    disposables.add(
      toDisposable(() => {
        observer.disconnect();
        for (const handle of tracked.values()) handle.dispose();
        tracked.clear();
      })
    );
    root.querySelectorAll<HTMLElement>(selector).forEach(add);
    observer.observe(root, { childList: true, subtree: true, attributeFilter: ['class'] });
  },
};
