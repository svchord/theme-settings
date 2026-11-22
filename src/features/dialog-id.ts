import type { ThemeFeature } from './types';

const ID_ATTR = 'data-theme-dialog-id';
const LAYOUT_ATTR = 'data-theme-dialog-layout';
const ACTIONS_ATTR = 'data-theme-dialog-actions';
const CONTENT_ATTR = 'data-theme-dialog-content';
const FORM_FIELD_SELECTOR =
  ":is(input:not([type='hidden']):not([type='file']), select, textarea, .b3-text-field, .b3-select)";
const IGNORED_CLASSES = new Set(['b3-dialog__container', 'b3-dialog__content', 'protyle']);
const ID_SELECTORS: Array<[string, string]> = [
  ['.switch-doc', 'recent-docs'],
  ['.document-title-dialog', 'rename'],
  ['.config__panel', 'settings'],
  ['.config-item', 'notebook-settings'],
  ['.template-manager', 'template-manager'],
  ['.history__repo', 'data-history'],
  ['.history__doc-compare-dialog', 'document-history'],
  ['.history__snapshot-diff-dialog', 'snapshot-diff'],
  ['#commands', 'command-palette'],
];

function semanticClasses(element: Element | null | undefined): string[] {
  if (!element) return [];
  return Array.from(element.classList).filter(
    (name) => !name.startsWith('fn__') && !name.startsWith('b3-dialog__container--') && !IGNORED_CLASSES.has(name)
  );
}

function isStandardWidth(dialog: HTMLElement): boolean {
  const width = dialog.querySelector<HTMLElement>('.b3-dialog__container')?.style.width.trim() ?? 'auto';
  if (!width || width === 'auto') return true;
  const match = /^([\d.]+)px$/.exec(width);
  return match ? Number(match[1]) <= 560 : false;
}

function selectorId(dialog: HTMLElement): string | null {
  for (const [selector, id] of ID_SELECTORS) {
    if (dialog.querySelector(selector)) return id;
  }
  return null;
}

function hasPreciseSelector(dialog: HTMLElement): boolean {
  if (dialog.hasAttribute('data-key')) return true;
  const container = dialog.querySelector('.b3-dialog__container');
  if (semanticClasses(container).length) return true;
  const body = dialog.querySelector('.b3-dialog__body')?.firstElementChild;
  return semanticClasses(body).length > 0;
}

function mark(root: ParentNode): void {
  for (const dialog of root.querySelectorAll<HTMLElement>('.b3-dialog')) {
    const content = dialog.querySelector('.b3-dialog__content');
    dialog.setAttribute(ACTIONS_ATTR, dialog.querySelector('.b3-dialog__action:not(.fn__none)') ? 'present' : 'none');
    if (content) {
      dialog.setAttribute(CONTENT_ATTR, content.querySelector('.b3-typography, .protyle') ? 'rich' : 'plain');
    } else {
      dialog.removeAttribute(CONTENT_ATTR);
    }
    if (content && isStandardWidth(dialog)) {
      const fields = Array.from(content.querySelectorAll<HTMLElement>(FORM_FIELD_SELECTOR));
      const singleInput = fields.length === 1 && fields[0]?.tagName === 'INPUT';
      const layout = content.querySelector('.b3-list, .b3-card, .data-import__list')
        ? 'list'
        : fields.length > 1 || (fields.length === 1 && !singleInput)
          ? 'form'
          : 'basic';
      dialog.setAttribute(LAYOUT_ATTR, layout);
    } else {
      dialog.removeAttribute(LAYOUT_ATTR);
    }

    const selector = selectorId(dialog);
    if (selector) {
      dialog.setAttribute(ID_ATTR, selector);
      continue;
    }

    if (hasPreciseSelector(dialog)) {
      dialog.removeAttribute(ID_ATTR);
      continue;
    }

    const title = (dialog.querySelector('.b3-dialog__header')?.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (title) dialog.setAttribute(ID_ATTR, title);
    else dialog.removeAttribute(ID_ATTR);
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
        dialog.removeAttribute(LAYOUT_ATTR);
        dialog.removeAttribute(ACTIONS_ATTR);
        dialog.removeAttribute(CONTENT_ATTR);
      }
    };
    signal.addEventListener('abort', cleanup, { once: true });
    return cleanup;
  },
};
