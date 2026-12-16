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
function spring(damping: number, stiffness: number, duration: number) {
  const ratio = Math.sqrt(1 - damping ** 2);
  const intervals = 64;
  const step = (duration * Math.sqrt(stiffness)) / (intervals * 1000);
  const values = Array.from({ length: intervals + 1 }, (_, i) => {
    const t = i * step;
    const response = ratio ? Math.cos(t * ratio) + (damping / ratio) * Math.sin(t * ratio) : 1 + t;
    return 1 - Math.exp(-damping * t) * response;
  });
  const end = values[values.length - 1]!;
  const points = values.map((value) => Number((value / end).toFixed(5)));
  points[0] = 0;
  points[intervals] = 1;
  return { duration, easing: `linear(${points.join(', ')})` };
}

export const springs = {
  'fast-spatial': spring(0.6, 800, 420),
  'default-spatial': spring(0.8, 380, 450),
  'slow-spatial': spring(0.8, 200, 610),
  /* 自定义档：官方 spatial 档都会过冲，而布局几何的过冲会把中心区压窄、闪出滚动条。
     刚度和时间窗沿用 default-spatial，只把阻尼提到 1（临界阻尼，零过冲）。 */
  'layout-spatial': spring(1, 380, 450),
  'fast-effects': spring(1, 3800, 149),
  'default-effects': spring(1, 1600, 190),
  'slow-effects': spring(1, 800, 326),
};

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

/** CSSAnimation 被移除时计算值会回到终点，先拷贝数值，不能保存活的 CSSStyleDeclaration。 */
export function motionFrame(el: HTMLElement) {
  const { scale, opacity, transformOrigin } = getComputedStyle(el);
  return { scale: scale && scale !== 'none' ? scale : '1', opacity: opacity || '1', transformOrigin };
}

export function startFrom(el: HTMLElement, frame?: ReturnType<typeof motionFrame>) {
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
