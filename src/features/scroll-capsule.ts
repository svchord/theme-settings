import { addDisposableListener } from '../dom';
import { watchMutations } from '../dom-mutation';
import { DisposableStore, toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';

/** 由插件裁决的胶囊收起状态：宿主的 mobile-chrome--hidden 分不清「用户滑页面」
 *  和「点了翻页/到底」，会误收正在操作的胶囊。主题只按这个类移出屏幕。 */
const HIDDEN_CLASS = 'theme-scroll--hidden';
/** 宿主的移动端阅读栏状态类，收起时由 mobile/main.js 切换。 */
const HOST_HIDDEN_CLASS = 'mobile-chrome--hidden';
const CONTAINER_SELECTOR = '.protyle-scroll';
/** 指针落在「胶囊左缘 → 编辑区右缘」这条竖带里时给胶囊挂的类，由主题负责显隐。 */
const HOTZONE_CLASS = 'theme-scroll--hover';

function watchHotzone(root: HTMLElement, disposables: DisposableStore, hoverAttribute: unknown): void {
  if (typeof window.matchMedia !== 'function') return;
  const attribute =
    typeof hoverAttribute === 'string' && /^data-[a-z][a-z0-9-]*$/.test(hoverAttribute) ? hoverAttribute : null;
  const listeners = disposables.add(new DisposableStore());
  const media = window.matchMedia('(hover: hover) and (pointer: fine)');
  let frame = 0;
  let active: HTMLElement | null = null;
  let pointer: PointerEvent | null = null;

  const setActive = (next: HTMLElement | null) => {
    if (next === active) return;
    active?.classList.remove(HOTZONE_CLASS);
    next?.classList.add(HOTZONE_CLASS);
    active = next;
  };
  const clear = () => {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    pointer = null;
    setActive(null);
  };
  const paint = () => {
    frame = 0;
    const event = pointer;
    pointer = null;
    if (!event || !(event.target instanceof Element)) return setActive(null);
    const owner = event.target.closest<HTMLElement>('.protyle');
    const capsule = owner?.querySelector<HTMLElement>(':scope > .protyle-scroll');
    if (!owner || !capsule) return setActive(null);
    // 垂直热区与编辑区等高，横向从当前胶囊左缘延伸到编辑区右缘。
    const rect = owner.getBoundingClientRect();
    const { clientX, clientY } = event;
    const inside =
      clientX >= capsule.getBoundingClientRect().left &&
      clientX <= rect.right &&
      clientY >= rect.top &&
      clientY <= rect.bottom;
    setActive(inside ? capsule : null);
  };

  const bind = () => {
    listeners.clear();
    if (!media.matches || (attribute && root.getAttribute(attribute) === 'off')) return;
    listeners.add(
      addDisposableListener(
        root,
        'pointermove',
        (event) => {
          if (!(event instanceof PointerEvent)) return;
          pointer = event;
          if (!frame) frame = requestAnimationFrame(paint);
        },
        { passive: true }
      )
    );
    listeners.add(addDisposableListener(root, 'pointerleave', clear));
    listeners.add(toDisposable(clear));
  };
  if (attribute) {
    const observer = watchMutations({ attributeFilter: [attribute], onRecords: () => bind() });
    observer.observe(root);
    disposables.add(toDisposable(() => observer.dispose()));
  }
  disposables.add(addDisposableListener(media, 'change', bind));
  bind();
}

/**
 * 滚动胶囊的收起裁决。
 *
 * 宿主按 scrollTop 增量判断阅读栏收放，翻页/到底这类程序化滚动和拖滑块都会
 * 让它误判，而误收的正是正在操作的那个胶囊。插件知道「用户正在操作」，
 * 所以收起与否由这里决定，主题只负责按 theme-scroll--hidden 把胶囊移出屏幕。
 *
 * 在胶囊上操作过就一直可见，直到用户真的用手势滚页面——否则手指一抬、
 * 宿主的阅读栏一收，正在点的胶囊就跟着淡出了。
 */
export const scrollCapsuleFeature: ThemeFeature = {
  id: 'scroll-capsule',
  mount({ root, options, disposables }) {
    watchHotzone(root, disposables, options.hoverAttribute);
    if (root.getAttribute('data-frontend')?.includes('desktop')) return;

    const pinnedContainers = new Set<HTMLElement>();

    const applyHidden = (): void => {
      /* 文档切换会换掉容器，先把已经离开文档的记下来清掉。 */
      for (const container of pinnedContainers) {
        if (!container.isConnected) pinnedContainers.delete(container);
      }
      const hostHidden = document.body.classList.contains(HOST_HIDDEN_CLASS);
      for (const container of root.querySelectorAll<HTMLElement>(CONTAINER_SELECTOR)) {
        container.classList.toggle(HIDDEN_CLASS, hostHidden && !pinnedContainers.has(container));
      }
    };

    const onPointerDown = (event: Event): void => {
      if (!(event.target instanceof Element)) return;
      const container = event.target.closest<HTMLElement>(CONTAINER_SELECTOR);
      if (!container) return;
      pinnedContainers.add(container);
      applyHidden();
    };

    /* 只认真实滚动手势，且起点不能落在胶囊上——在胶囊里拖滑块不算页面滚动。 */
    const onScrollGesture = (event: Event): void => {
      if (!(event.target instanceof Element)) return;
      if (event.target.closest(CONTAINER_SELECTOR) !== null) return;
      if (pinnedContainers.size === 0) return;
      pinnedContainers.clear();
      applyHidden();
    };

    disposables.add(addDisposableListener(root, 'pointerdown', onPointerDown, { capture: true }));
    disposables.add(addDisposableListener(root, 'touchmove', onScrollGesture, { capture: true, passive: true }));
    disposables.add(addDisposableListener(root, 'wheel', onScrollGesture, { capture: true, passive: true }));

    /* 宿主切换 mobile-chrome--hidden 时同步；进页面先对一次，恢复已收起的会话。 */
    const bodyObserver = watchMutations({
      attributes: true,
      attributeFilter: ['class'],
      onRecords: () => applyHidden(),
    });
    bodyObserver.observe(document.body);
    applyHidden();

    disposables.add(
      toDisposable(() => {
        bodyObserver.dispose();
        for (const el of root.querySelectorAll('.' + HIDDEN_CLASS)) el.classList.remove(HIDDEN_CLASS);
      })
    );
  },
};
