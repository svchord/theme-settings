import { watchMutations } from '../dom-mutation';
import { toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';

const TOOLBAR_ID = 'toolbar';
const SLOT_CLASS = 'theme-topbar-logo';
const ICON_ID = 'iconSiYuan';
const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

function createSlot(): HTMLElement {
  const slot = document.createElement('div');
  slot.className = SLOT_CLASS;
  slot.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS(SVG_NS, 'svg');
  const use = document.createElementNS(SVG_NS, 'use');
  use.setAttribute('href', `#${ICON_ID}`);
  use.setAttributeNS(XLINK_NS, 'xlink:href', `#${ICON_ID}`);
  svg.append(use);
  slot.append(svg);
  return slot;
}

/**
 * 顶栏左上角的思源图标位。
 *
 * 由主题在 theme-setting.json 里声明并加开关，这里只负责把占位挂到 #toolbar 首位；
 * 宽度对齐左侧停靠栏、高度撑满顶栏、图标尺寸都由主题样式决定。
 * 宿主重排顶栏项或重建 #toolbar 时补回，避免图标在某次设置变更后消失。
 */
export const topbarLogoFeature: ThemeFeature = {
  id: 'topbar-logo',
  mount({ root, disposables }) {
    let disposed = false;
    let bound: HTMLElement | null = null;
    let frame = 0;

    const observer = watchMutations({ childList: true, onRecords: () => schedule() });

    function schedule(): void {
      if (disposed || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        ensure();
      });
    }

    function bind(): void {
      observer.disconnect();
      bound = document.getElementById(TOOLBAR_ID);
      observer.observe(document.body);
      if (bound) observer.observe(bound);
    }

    function ensure(): void {
      if (disposed) return;
      const host = document.getElementById(TOOLBAR_ID);
      if (host !== bound) bind();
      if (!host || host.querySelector(`:scope > .${SLOT_CLASS}`)) return;
      host.prepend(createSlot());
    }

    bind();
    ensure();

    disposables.add(
      toDisposable(() => {
        disposed = true;
        observer.dispose();
        if (frame) cancelAnimationFrame(frame);
        for (const slot of root.querySelectorAll(`.${SLOT_CLASS}`)) slot.remove();
      })
    );
  },
};
