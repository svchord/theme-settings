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

export function menuDuration(el: HTMLElement, phase: 'enter' | 'exit', popup = false): number {
  if (reducedMotion()) return 0;
  const style = getComputedStyle(el);
  const override = popup ? style.getPropertyValue(`--ts-popup-${phase}-duration`).trim() : '';
  return parseDuration(
    override || style.getPropertyValue(`--ts-menu-${phase}-duration`),
    phase === 'enter' ? 420 : 149
  );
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
