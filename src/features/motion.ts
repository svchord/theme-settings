/** CSS 时间按单位解析。非法值才回退，0 代表立即完成。 */
export function parseDuration(raw: string, fallback: number): number {
  const match = /^(\d*\.?\d+)(ms|s)$/i.exec(raw.trim());
  if (!match) return raw.trim() === '0' ? 0 : fallback;
  const ms = Number(match[1]) * (match[2].toLowerCase() === 's' ? 1000 : 1);
  return Number.isFinite(ms) ? ms : fallback;
}

export function reducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/* CSS linear() 的横坐标是归一化时间，采样必须和对应的时长成对。
   末点不能直接写成 1：窗口结束时弹簧往往还没走到 1（临界阻尼 450ms 只有 0.9985），
   硬补 1 会让最后 1/64 段速度突增数倍，收尾出现可见的小跳。先取窗口末端的真实值，
   再把整条曲线按它归一化，这样末点连续为 1，形状只差一个常数倍。 */
function springPoints(damping: number, stiffness: number, duration: number, velocity = 0) {
  const ratio = Math.sqrt(1 - damping ** 2);
  const intervals = 64;
  const frequency = Math.sqrt(stiffness);
  const step = (duration * frequency) / (intervals * 1000);
  const coefficient = damping - velocity / frequency;
  const values = Array.from({ length: intervals + 1 }, (_, i) => {
    const t = i * step;
    const response = ratio ? Math.cos(t * ratio) + (coefficient / ratio) * Math.sin(t * ratio) : 1 + coefficient * t;
    return 1 - Math.exp(-damping * t) * response;
  });
  const end = values[values.length - 1]!;
  const points = values.map((value) => Number((value / end).toFixed(5)));
  points[0] = 0;
  points[intervals] = 1;
  return points;
}

const FAST_SPATIAL = [0.6, 800, 420] as const;
const fastPoints = springPoints(...FAST_SPATIAL);
const DEFAULT_SPATIAL = [0.8, 380, 450] as const;
const defaultPoints = springPoints(...DEFAULT_SPATIAL);
const linear = (points: number[]) => `linear(${points.join(', ')})`;

function spring(damping: number, stiffness: number, duration: number) {
  return { duration, easing: linear(springPoints(damping, stiffness, duration)) };
}

export const springs = {
  'fast-spatial': { duration: FAST_SPATIAL[2], easing: linear(fastPoints) },
  'default-spatial': { duration: DEFAULT_SPATIAL[2], easing: linear(defaultPoints) },
  'slow-spatial': spring(0.8, 200, 610),
  /* 自定义档：官方 spatial 档都会过冲，而布局几何的过冲会把中心区压窄、闪出滚动条。
     刚度和时间窗沿用 default-spatial，只把阻尼提到 1（临界阻尼，零过冲）。 */
  'layout-spatial': spring(1, 380, 450),
  'fast-effects': spring(1, 3800, 149),
  'default-effects': spring(1, 1600, 190),
  'slow-effects': spring(1, 800, 326),
};

function sameCurve(easing: string, points: number[]) {
  if (!easing.startsWith('linear(')) return false;
  const samples = easing.slice(7, -1).split(',');
  return samples.length === points.length && samples.every((value, i) => Number(value) === points[i]);
}

// 用实际播放区间的斜率估计速度，单位与属性一致，时间按秒。
function sample(points: number[], animation: Animation, duration: number, from: number, to: number) {
  const time = animation.currentTime;
  if (typeof time !== 'number' || time < 0 || time >= duration) return;
  const step = duration / (points.length - 1);
  const index = Math.min(points.length - 2, Math.floor(time / step));
  const delta = points[index + 1] - points[index];
  return {
    position: from + (to - from) * (points[index] + delta * (time / step - index)),
    velocity: time ? ((to - from) * delta * 1000) / step : 0,
  };
}

// 剩余位移不足当前速度下的 10ms 行程时，避免近零除法放大误差。
function initialVelocity(distance: number, velocity: number) {
  return Math.abs(distance) > Math.abs(velocity) / 100 ? velocity / distance : 0;
}

export function spatialTrack(timing: { duration: number; easing: string }, from: number, to: number, velocity = 0) {
  const { duration, easing } = timing;
  const preset = springs['default-spatial'];
  const matches = duration === preset.duration && (easing === preset.easing || sameCurve(easing, defaultPoints));
  const initial = matches ? initialVelocity(to - from, velocity) : 0;
  const points = initial ? springPoints(...DEFAULT_SPATIAL, initial) : defaultPoints;
  return {
    easing: initial ? linear(points) : easing,
    sample: (animation: Animation) => (matches ? sample(points, animation, duration, from, to) : undefined),
  };
}

/** 低特异性让主题可以覆盖所有档位，也让插件在其他主题下独立运行。 */
export const motionDefaults = `:where(:root) {
  ${Object.entries(springs)
    .map(([name, { duration, easing }]) => {
      const prefix = `--ts-motion-${name}`;
      return `${prefix}-duration: ${duration}ms; ${prefix}-easing: ${easing}; ${prefix}: var(${prefix}-duration) var(${prefix}-easing);`;
    })
    .join('\n')}
}
@media (prefers-reduced-motion: reduce) {
  :where(:root) { ${Object.keys(springs)
    .map((name) => `--ts-motion-${name}-duration: 0ms;`)
    .join(' ')} }
}`;

export function motionTiming(style: CSSStyleDeclaration, name: keyof typeof springs, ...prefixes: string[]) {
  const read = (part: string) => {
    for (const prefix of prefixes) {
      const value = style.getPropertyValue(`${prefix}-${part}`).trim();
      if (value) return value;
    }
    return style.getPropertyValue(`--ts-motion-${name}-${part}`).trim();
  };
  return {
    duration: reducedMotion() ? 0 : parseDuration(read('duration'), springs[name].duration),
    easing: read('easing') || springs[name].easing,
  };
}

// CSS 缩放用关键帧缓动，effect.progress 只有时间进度。只接续本插件按 FastSpatial 采样的曲线。
function reversedScale(el: HTMLElement, scale: number) {
  const anim = el
    .getAnimations?.()
    .find(
      (a) => 'animationName' in a && /^(ts-menu|theme-settings-panel)(-exit)?-scale$/.test(String(a.animationName))
    );
  const effect = anim?.effect;
  if (!anim || !(effect instanceof KeyframeEffect) || effect.getTiming().duration !== FAST_SPATIAL[2]) return;
  const [first, last] = effect.getKeyframes();
  if (!first || !last) return;
  const from = Number(first.scale),
    to = Number(last.scale);
  // 浏览器会将 linear() 的横坐标展开为百分比。内联的重定向曲线保留原始等距采样。
  const previous = el.style.getPropertyValue('--ts-from-scale-easing');
  const points = previous ? previous.slice(7, -1).split(',').map(Number) : fastPoints;
  const easing = first.easing.replace(/\s+[\d.]+%/g, '');
  if (!sameCurve(easing, points)) return;
  const speed = sample(points, anim, FAST_SPATIAL[2], from, to)?.velocity;
  if (!speed) return;
  const initial = initialVelocity((to === 1 ? 0.8 : 1) - scale, speed);
  if (initial) return linear(springPoints(...FAST_SPATIAL, initial));
}

/** CSSAnimation 被移除时计算值会回到终点，先拷贝数值，不能保存活的 CSSStyleDeclaration。 */
export function motionFrame(el: HTMLElement) {
  const { scale, opacity, transformOrigin } = getComputedStyle(el);
  const current = scale && scale !== 'none' ? scale : '1';
  return { scale: current, opacity: opacity || '1', transformOrigin, scaleEasing: reversedScale(el, Number(current)) };
}

export function startFrom(el: HTMLElement, frame?: ReturnType<typeof motionFrame>) {
  if (frame?.scaleEasing) el.style.setProperty('--ts-from-scale-easing', frame.scaleEasing);
  else el.style.removeProperty('--ts-from-scale-easing');
  if (frame) {
    el.style.setProperty('--ts-from-scale', frame.scale);
    el.style.setProperty('--ts-from-opacity', frame.opacity);
  } else {
    el.style.removeProperty('--ts-from-scale');
    el.style.removeProperty('--ts-from-opacity');
  }
}

export function menuDuration(el: HTMLElement, phase: 'enter' | 'exit', popup = false): number {
  const preset = phase === 'enter' ? 'fast-spatial' : 'fast-effects';
  const menu = `--ts-menu-${phase}`;
  return motionTiming(getComputedStyle(el), preset, ...(popup ? [`--ts-popup-${phase}`, menu] : [menu])).duration;
}

/** 子节点的 animationend 会冒泡，缩放和淡出也各自触发一次。退场以淡出结束为准。 */
export function onFadeOut(el: HTMLElement, duration: number, cleanup: () => void): () => void {
  let pending = true;
  const onEnd = (event: AnimationEvent) => {
    if (event.target === el && event.animationName === 'ts-menu-exit-fade') finish();
  };
  const finish = () => {
    if (!pending) return;
    pending = false;
    window.clearTimeout(timer);
    el.removeEventListener('animationend', onEnd);
    cleanup();
  };
  const timer = window.setTimeout(finish, duration + 120);
  el.addEventListener('animationend', onEnd);
  return finish;
}
