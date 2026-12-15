import { insertStyle, toDisposable, type IDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';

const DEFAULT_SELECTOR = '.b3-button--progress-text';
const INDICATOR_CLASS = 'theme-install-progress';
const STYLE_ID = 'theme-settings-install-progress';

/*
 * 与 Compose CircularProgressIndicatorTokens 等比缩放（原规格 40dp 直径）：
 * Size 40、ActiveThickness 4、ActiveWaveAmplitude 1.6、ActiveWaveWavelength 15。
 * 集市按钮只有 28px 高、宽度随文字收缩，指示器取 14px（0.35 倍），描边和振幅同步缩放。
 */
const SIZE = 14;
const STROKE = 1.6;
const AMPLITUDE = 0.5;
const WAVELENGTH = 5.25;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/* M3 indicatorAmplitude：10% 以下和 95% 以上不出波形，避免起止端出现半个波。 */
const WAVE_MIN = 0.1;
const WAVE_MAX = 0.95;

const STYLE_TEXT = `
.${INDICATOR_CLASS} {
  /* 主题可覆盖这三个变量：SVG 用 viewBox 缩放，改尺寸不会破坏波形比例。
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

/**
 * 沿圆周采样正弦波，画成一条开放路径。
 * amplitude 为 0 时退化成圆弧，端点收在起始角度上。
 */
function wavePath(ratio: number, amplitude: number): string {
  const length = CIRCUMFERENCE * ratio;
  if (length <= 0) return '';
  const steps = Math.max(32, Math.round(length / 0.6));
  const points: Array<[number, number]> = [];
  for (let index = 0; index <= steps; index += 1) {
    const progress = index / steps;
    const angle = -Math.PI / 2 + (progress * length) / RADIUS;
    const offset = amplitude === 0 ? 0 : Math.sin(((progress * length) / WAVELENGTH) * Math.PI * 2) * amplitude;
    const radius = RADIUS + offset;
    points.push([SIZE / 2 + Math.cos(angle) * radius, SIZE / 2 + Math.sin(angle) * radius]);
  }
  return points.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`).join(' ');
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

  // 宿主每次推送进度都会覆盖 textContent。微任务内补回同一节点，首帧绘制前就能恢复。
  const update = () => {
    if (indicator.parentNode !== button) button.prepend(indicator);
    const ratio = readRatio(button);
    const amplitude = ratio > WAVE_MIN && ratio < WAVE_MAX ? AMPLITUDE : 0;
    path.setAttribute('d', wavePath(ratio, amplitude));
  };
  update();
  const observer = new MutationObserver(update);
  observer.observe(button, { childList: true, attributeFilter: ['style'] });
  return toDisposable(() => {
    observer.disconnect();
    indicator.remove();
  });
}

export const installProgressFeature: ThemeFeature = {
  id: 'install-progress',
  mount({ root, options, disposables }) {
    const selector =
      typeof options.selector === 'string' && options.selector.trim() ? options.selector.trim() : DEFAULT_SELECTOR;
    const tracked = new Map<HTMLElement, IDisposable>();

    const add = (button: HTMLElement) => {
      if (!tracked.has(button) && !button.closest('.' + INDICATOR_CLASS)) tracked.set(button, mountIndicator(button));
    };
    const scan = (node: HTMLElement) => {
      if (node.matches(selector)) add(node);
      node.querySelectorAll<HTMLElement>(selector).forEach(add);
    };

    const observer = new MutationObserver((records) => {
      for (const { target, addedNodes, type } of records) {
        if (type === 'attributes' && target instanceof HTMLElement) {
          if (selector !== DEFAULT_SELECTOR) scan(target);
          else if (target.matches(selector)) add(target);
        }
        for (const node of addedNodes) {
          if (node instanceof HTMLElement && !node.classList.contains(INDICATOR_CLASS) && root.contains(node))
            scan(node);
        }
      }
      for (const [button, handle] of tracked) {
        if (root.contains(button) && button.matches(selector)) continue;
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
