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
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: ${SIZE}px;
  height: ${SIZE}px;
  margin-inline-end: 4px;
  pointer-events: none;
}
.${INDICATOR_CLASS} svg {
  display: block;
  overflow: visible;
}
`;

type ProgressButton = HTMLElement & { __themeInstallProgress?: InstallState };

interface InstallState {
  /** 宿主用 button.textContent 覆写内容，这里接管写入并补回指示器。 */
  restore: () => void;
  indicator: HTMLElement;
  path: SVGPathElement;
  track: SVGCircleElement;
  ratio: number;
  wave: number;
}

function ensureStyle(): void {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = STYLE_TEXT;
  document.head.append(style);
}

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

function render(state: InstallState): void {
  const ratio = state.ratio;
  const amplitude = ratio > WAVE_MIN && ratio < WAVE_MAX ? AMPLITUDE : 0;
  state.path.setAttribute('d', wavePath(ratio, amplitude));
  // 波峰会溢出圆环边界，振幅非零时把描边端点也画出来，避免看起来缺角。
  state.track.setAttribute('opacity', '0.28');
}

function mountIndicator(button: ProgressButton, signal: AbortSignal): void {
  if (button.__themeInstallProgress) return;

  const indicator = document.createElement('span');
  indicator.className = INDICATOR_CLASS;
  indicator.setAttribute('aria-hidden', 'true');

  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('width', String(SIZE));
  svg.setAttribute('height', String(SIZE));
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

  const state: InstallState = {
    restore: () => {},
    indicator,
    path,
    track,
    ratio: readRatio(button),
    wave: 0,
  };
  render(state);

  /*
   * 宿主每收到一次 downloadProgress 就执行 button.textContent = "取消 N%"，
   * 直接插入的子节点会被整段清掉。在实例上接管 textContent：写入后立刻补回指示器。
   */
  const descriptor = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent');
  if (descriptor?.get && descriptor.set) {
    const original = { get: descriptor.get, set: descriptor.set };
    Object.defineProperty(button, 'textContent', {
      configurable: true,
      enumerable: descriptor.enumerable ?? false,
      get(this: Node) {
        return original.get.call(this);
      },
      set(this: Node, value: string | null) {
        original.set.call(this, value);
        if (!button.contains(indicator)) button.prepend(indicator);
        state.ratio = readRatio(button);
        render(state);
      },
    });
    state.restore = () => {
      delete (button as { textContent?: unknown }).textContent;
    };
  }

  button.prepend(indicator);
  button.__themeInstallProgress = state;

  signal.addEventListener(
    'abort',
    () => {
      state.restore();
      indicator.remove();
      delete button.__themeInstallProgress;
    },
    { once: true }
  );
}

/**
 * 集市安装/更新按钮的进度指示器。
 * 宿主把进度写成按钮文本和 --b3-progress，这里在按钮左侧补一个 M3 CircularWavy 样式的圆环。
 */
export const installProgressFeature: ThemeFeature = {
  id: 'install-progress',
  title: { default: 'Install progress', 'zh-CN': '安装进度' },
  settings: [
    {
      id: 'install-progress-enabled',
      type: 'switch',
      title: { default: 'Circular progress on install buttons', 'zh-CN': '安装按钮显示环形进度' },
      description: {
        default: 'Adds a Material 3 wavy circular indicator to marketplace install and update buttons.',
        'zh-CN': '在集市安装/更新按钮左侧显示 Material 3 环形进度。',
      },
      default: true,
    },
  ],
  mount({ root, options, getValues, signal }) {
    const selector =
      typeof options.selector === 'string' && options.selector.trim() ? options.selector.trim() : DEFAULT_SELECTOR;
    ensureStyle();

    const isEnabled = () => getValues()['install-progress-enabled'] !== false;
    const tracked = new Map<ProgressButton, AbortController>();

    const sync = (): void => {
      if (!isEnabled()) {
        for (const [button, controller] of tracked) {
          controller.abort();
          tracked.delete(button);
        }
        return;
      }
      for (const element of root.querySelectorAll<ProgressButton>(selector)) {
        if (tracked.has(element)) continue;
        const controller = new AbortController();
        tracked.set(element, controller);
        mountIndicator(element, controller.signal);
      }
      // 宿主完成安装后会移除 progress-text 类，对应实例随之清理。
      for (const [button, controller] of tracked) {
        if (!button.isConnected || !button.classList.contains('b3-button--progress-text')) {
          controller.abort();
          tracked.delete(button);
        }
      }
    };

    sync();

    const observer = new MutationObserver(() => sync());
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });

    const stopObserver = () => observer.disconnect();
    signal.addEventListener('abort', stopObserver, { once: true });

    return () => {
      stopObserver();
      for (const controller of tracked.values()) controller.abort();
      tracked.clear();
    };
  },
};
