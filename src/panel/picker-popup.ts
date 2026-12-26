export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function syncLayer(panel: HTMLElement): void {
  const siyuan = window.siyuan;
  if (!siyuan || typeof siyuan.zIndex !== 'number') return;
  panel.style.zIndex = String(++siyuan.zIndex);
}

export function positionPanel(panel: HTMLElement, anchor: HTMLElement): void {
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

interface Picker {
  anchor: HTMLElement;
  panel: HTMLElement;
  commit?(): void;
  dispose(): void;
  sync(value: string): void;
}

let active: Picker | undefined;

export function pickerFor(anchor: HTMLElement) {
  return active?.anchor === anchor ? active : undefined;
}

export function disposePicker(commit = false) {
  const previous = active;
  active = undefined;
  if (!previous) return;
  try {
    if (commit) previous.commit?.();
  } finally {
    previous.dispose();
  }
}

export interface PickerMenu {
  trigger: HTMLButtonElement;
  readonly element: HTMLElement | null;
  close(restoreFocus: boolean): void;
}

export function mountPicker(picker: Picker, signal: AbortSignal, close: (focus: boolean) => void, menu?: PickerMenu) {
  const { panel, anchor } = picker;
  active = picker;
  document.body.append(panel);
  syncLayer(panel);
  positionPanel(panel, anchor);
  const capture = { capture: true, signal };
  document.addEventListener(
    'pointerdown',
    (event) => {
      const target = event.target;
      if (!(target instanceof Node) || menu?.element?.contains(target)) return;
      if (!menu?.trigger.contains(target)) menu?.close(false);
      if (!panel.contains(target) && !anchor.contains(target)) close(false);
    },
    capture
  );

  // 浮层挂在 body 下，先于宿主弹窗处理焦点循环和 Escape。
  window.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' && event.key !== 'Tab') return;
      event.preventDefault();
      event.stopPropagation();
      if (event.key === 'Escape') return menu?.element ? menu.close(true) : close(true);
      const current = menu?.element ? menu.trigger : document.activeElement;
      menu?.close(false);
      const controls = Array.from(
        panel.querySelectorAll<HTMLElement>('input:enabled, select:enabled, button:enabled')
      ).filter((el) => !el.closest('[hidden]'));
      const index = controls.findIndex((item) => item === current);
      const next = event.shiftKey ? (index <= 0 ? controls.length - 1 : index - 1) : (index + 1) % controls.length;
      controls[next]?.focus();
    },
    capture
  );
  const reposition = () => {
    menu?.close(false);
    positionPanel(panel, anchor);
  };
  window.addEventListener('resize', reposition, { signal });
  document.addEventListener(
    'scroll',
    (event) => {
      if (event.target instanceof Node && panel.contains(event.target)) menu?.close(false);
      if (event.target instanceof Element && event.target.contains(anchor)) reposition();
    },
    capture
  );
  panel.focus({ preventScroll: true });
}

export function releasePicker(panel: HTMLElement) {
  if (active?.panel === panel) active = undefined;
  panel.remove();
}
