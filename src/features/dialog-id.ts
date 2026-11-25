import type { ThemeFeature } from './types';

const ID_ATTR = 'data-theme-dialog-id';
const NOTICE_ATTR = 'data-theme-dialog-notice';
const ACTIONS_ATTR = 'data-theme-dialog-actions';

/**
 * 弹窗 → 主题 id。按顺序匹配，先命中先用；同一条弹窗只会得到一个 id。
 * 这些值被 src/patterns/dialog/*.scss 直接引用，增删要同步主题。
 */
const ID_RULES: ReadonlyArray<readonly [selector: string, id: string]> = [
  ['.switch-doc', 'recent-docs'],
  ['.document-title-dialog', 'rename'],
  ['.config__panel', 'settings'],
  ['.data-migration__item', 'data-migration'],
  ['.template-manager', 'template-manager'],
  ['.history__repo', 'data-history'],
  ['.history__doc-compare-dialog', 'document-history'],
  ['.history__snapshot-diff-dialog', 'snapshot-diff'],
  ['#commands', 'command-palette'],
];

const IGNORED_CLASSES = new Set(['b3-dialog__container', 'b3-dialog__content', 'protyle']);

/**
 * 只要正文里出现任意一个可交互控件，就不是"纯文本通知"。
 * 覆盖输入类、开关、下拉、滑块、按钮、可编辑区、拖拽上传区；
 * 行内代码、加粗、链接这类纯文本标记不在其中，因此不影响判定。
 */
const INTERACTIVE_SELECTOR = [
  'input',
  'textarea',
  'select',
  'button',
  'a[href]',
  '[contenteditable]',
  '[tabindex]',
  '.b3-text-field',
  '.b3-select',
  '.b3-switch',
  '.b3-slider',
  '.b3-button',
  '.b3-radio',
  '.b3-checkbox',
  '[data-field]',
  '[data-panel]',
  '[data-type]',
  '.protyle',
  '.b3-typography img',
].join(', ');

function semanticClasses(element: Element | null | undefined): string[] {
  if (!element) return [];
  return Array.from(element.classList).filter(
    (name) => !name.startsWith('fn__') && !name.startsWith('b3-dialog__container--') && !IGNORED_CLASSES.has(name)
  );
}

/** 宿主给过具体标识（data-key 或语义 class）时，主题用现成选择器就能命中，不必再发 id。 */
function hasOwnSelector(dialog: HTMLElement): boolean {
  if (dialog.hasAttribute('data-key')) return true;
  const container = dialog.querySelector('.b3-dialog__container');
  if (semanticClasses(container).length) return true;
  const body = dialog.querySelector('.b3-dialog__body')?.firstElementChild;
  return semanticClasses(body).length > 0;
}

function resolveId(dialog: HTMLElement): string | null {
  for (const [selector, id] of ID_RULES) {
    if (dialog.querySelector(selector)) return id;
  }
  if (hasOwnSelector(dialog)) return null;
  const title = (dialog.querySelector('.b3-dialog__header')?.textContent ?? '').replace(/\s+/g, ' ').trim();
  return title || null;
}

/**
 * 纯文本通知：有正文、有标题、且正文里没有任何可交互控件。
 * 没有正文的弹窗（如 Mt 这类空壳）不参与，避免把占位弹窗压成 280px。
 */
function isNotice(dialog: HTMLElement, content: Element | null): boolean {
  if (!content) return false;
  const title = dialog.querySelector('.b3-dialog__header')?.textContent?.trim();
  if (!title) return false;
  return !content.querySelector(INTERACTIVE_SELECTOR);
}

function mark(root: ParentNode): void {
  for (const dialog of root.querySelectorAll<HTMLElement>('.b3-dialog')) {
    const content = dialog.querySelector('.b3-dialog__content');

    dialog.setAttribute(ACTIONS_ATTR, dialog.querySelector('.b3-dialog__action:not(.fn__none)') ? 'present' : 'none');

    const id = resolveId(dialog);
    if (id) dialog.setAttribute(ID_ATTR, id);
    else dialog.removeAttribute(ID_ATTR);

    if (isNotice(dialog, content)) dialog.setAttribute(NOTICE_ATTR, 'true');
    else dialog.removeAttribute(NOTICE_ATTR);
  }
}

export const dialogIdFeature: ThemeFeature = {
  id: 'dialog-id',
  title: { default: 'Dialog ID', 'zh-CN': '弹窗标识' },
  mount({ root, signal }) {
    const raf =
      typeof requestAnimationFrame === 'function'
        ? requestAnimationFrame
        : (cb: FrameRequestCallback) => window.setTimeout(cb, 0);
    const cancel =
      typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : (id: number) => window.clearTimeout(id);
    let frame = 0;
    const schedule = (): void => {
      if (frame) return;
      frame = raf(() => {
        frame = 0;
        mark(root);
      });
    };
    const observer = new MutationObserver(() => schedule());
    observer.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-key'] });
    mark(root);
    const cleanup = (): void => {
      observer.disconnect();
      if (frame) cancel(frame);
      for (const dialog of root.querySelectorAll<HTMLElement>('.b3-dialog')) {
        dialog.removeAttribute(ID_ATTR);
        dialog.removeAttribute(NOTICE_ATTR);
        dialog.removeAttribute(ACTIONS_ATTR);
      }
    };
    signal.addEventListener('abort', cleanup, { once: true });
    return cleanup;
  },
};
