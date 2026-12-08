import { addDisposableListener } from '../dom';
import { toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';

/** 由插件裁决的胶囊收起状态：宿主的 mobile-chrome--hidden 分不清「用户滑页面」
 *  和「点了翻页/到底」，会误收正在操作的胶囊。主题只按这个类移出屏幕。 */
const HIDDEN_CLASS = 'theme-scroll--hidden';
/** 宿主的移动端阅读栏状态类，收起时由 mobile/main.js 切换。 */
const HOST_HIDDEN_CLASS = 'mobile-chrome--hidden';
const CONTAINER_SELECTOR = '.protyle-scroll';
/** 指针落在「胶囊左缘 → 编辑区右缘」这条竖带里时给胶囊挂的类，由主题负责显隐。 */
const HOTZONE_CLASS = 'theme-scroll--hover';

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
  title: { default: 'Scroll capsule auto-hide', 'zh-CN': '滚动胶囊自动收起' },
  mount({ root, disposables }) {
    const pinnedContainers = new Set<HTMLElement>();

    const applyHidden = (): void => {
      /* 文档切换会换掉容器，先把已经离开文档的记下来清掉。 */
      for (const container of pinnedContainers) {
        if (!container.isConnected) pinnedContainers.delete(container);
      }
      const hostHidden = document.body.classList.contains(HOST_HIDDEN_CLASS);
      for (const container of document.querySelectorAll<HTMLElement>(CONTAINER_SELECTOR)) {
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

    /* 桌面端：胶囊只有 296 高，隐藏时指针很难正好落上去。把热区扩成编辑区右缘
     * 整条竖带（宽度同胶囊，上下到编辑区顶底）。不插 DOM、不挡点击——只跟踪指针
     * 位置挂类，显隐和过渡仍由主题的 CSS 决定。触屏没有 hover，不挂。 */
    let frame = 0;
    let target: Element | null = null;
    let pointerX = 0;
    let pointerY = 0;

    const paintHotzone = (): void => {
      frame = 0;
      const owner = target?.closest<HTMLElement>('.protyle') ?? null;
      for (const container of document.querySelectorAll<HTMLElement>(CONTAINER_SELECTOR)) {
        const protyle = container.closest<HTMLElement>('.protyle');
        let inside = false;
        if (protyle && protyle === owner) {
          const rect = protyle.getBoundingClientRect();
          /* 左边界取胶囊自己的左缘，不写死宽度：胶囊宽度或 right 留白变了也不用改这里。
             右边界到编辑区右缘，原生滚动条那一列也算在带内。 */
          const capsule = container.getBoundingClientRect();
          inside =
            pointerX >= capsule.left && pointerX <= rect.right && pointerY >= rect.top && pointerY <= rect.bottom;
        }
        container.classList.toggle(HOTZONE_CLASS, inside);
      }
    };

    const onPointerMove = (event: Event): void => {
      if (!(event instanceof PointerEvent)) return;
      target = event.target instanceof Element ? event.target : null;
      pointerX = event.clientX;
      pointerY = event.clientY;
      if (frame) return;
      frame = requestAnimationFrame(paintHotzone);
    };

    if (window.matchMedia('(hover: hover) and (pointer: fine)').matches) {
      disposables.add(addDisposableListener(root, 'pointermove', onPointerMove, { passive: true }));
      disposables.add(
        addDisposableListener(
          root,
          'pointerleave',
          () => {
            target = null;
            if (!frame) frame = requestAnimationFrame(paintHotzone);
          },
          { passive: true }
        )
      );
      disposables.add(
        toDisposable(() => {
          if (frame) cancelAnimationFrame(frame);
          for (const container of document.querySelectorAll<HTMLElement>(CONTAINER_SELECTOR)) {
            container.classList.remove(HOTZONE_CLASS);
          }
        })
      );
    }

    disposables.add(addDisposableListener(root, 'pointerdown', onPointerDown, { capture: true }));
    disposables.add(addDisposableListener(root, 'touchmove', onScrollGesture, { capture: true, passive: true }));
    disposables.add(addDisposableListener(root, 'wheel', onScrollGesture, { capture: true, passive: true }));

    /* 宿主切换 mobile-chrome--hidden 时同步；进页面先对一次，恢复已收起的会话。 */
    const bodyObserver = new MutationObserver(applyHidden);
    bodyObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    applyHidden();

    disposables.add(toDisposable(() => bodyObserver.disconnect()));
  },
};
