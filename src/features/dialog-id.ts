import { toDisposable } from '../lifecycle';
import type { ThemeFeature } from './types';

const ID_ATTR = 'data-theme-dialog-id';
const NOTICE_ATTR = 'data-theme-dialog-notice';
const ACTIONS_ATTR = 'data-theme-dialog-actions';

/**
 * 弹窗 → 主题 id。按顺序匹配，先命中先用；同一条弹窗只会得到一个 id。
 * 这些值被配套主题仓库的 src/patterns/dialog/*.scss 直接引用，增删要同步主题。
 *
 * 锚点必须来自宿主的硬编码结构（data-key / 元素 id / 语义 class / 独特 data-type），
 * 不能用标题文本——标题取自 window.siyuan.languages，切换界面语言就会变。
 * 全部条目由扫描 main.js 的 Dialog 调用点得出。
 */
const ID_RULES: ReadonlyArray<readonly [selector: string, id: string]> = [
  // —— 大型面板 ——
  ['.switch-doc', 'recent-docs'],
  ['.config__panel', 'settings'],
  ['.data-migration__item', 'data-migration'],
  ['.template-manager', 'template-manager'],
  ['.history__repo', 'data-history'],
  ['.history__doc-compare-dialog', 'document-history'],
  ['.history__snapshot-diff-dialog', 'snapshot-diff'],
  ['.av__collection-tabs', 'automation-manager'],
  ['.asset-picker', 'asset-picker'],
  ['.av-related-view__picker', 'related-view-picker'],

  // —— 表单类 ——
  ['#oidcConfigForm', 'oidc'],
  ['#aiMcpServerName', 'mcp-server'],
  ['.export-md__content', 'export-markdown'],
  ['.config-sync-form', 'sync-config'],
  ['.config-item--save-path', 'notebook-settings'],
  ['.custom-attr', 'custom-attr'],
  ['.image-ocr', 'ocr-result'],

  // —— 取色器 ——
  ['[data-type="inlineStyleList"]', 'color-panel'],
  ['[data-type="avCustomColorList"]', 'color-panel-av'],

  // —— 小弹窗 ——
  ['.document-title-dialog', 'rename'],
  ['#commands', 'command-palette'],
  ['.emojis', 'emoji-picker'],
  ['#recentDocsSort', 'recent-docs-sort'],
  ['#foldTree', 'fold-list'],
  ['#transactionError', 'transaction-error'],
  ['#confirmPassword', 'sync-init-key'],
  ['#ocrImportConfirm', 'ocr-import'],
];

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

/**
 * 只按 ID_RULES 匹配，不再按标题兜底——标题来自语言包，切语言就失效。
 * 未登记的弹窗不发光 id，主题改用宿主自己的 data-key 选择器。
 */
function resolveId(dialog: HTMLElement): string | null {
  for (const [selector, id] of ID_RULES) {
    if (dialog.querySelector(selector)) return id;
  }
  return null;
}

/** 已归类为 form dialog 的 id，不再参与纯文本通知判定。 */
const FORM_DIALOG_IDS = new Set([
  'export-markdown',
  'mcp-server',
  'oidc',
  'color-panel',
  'color-panel-av',
  'sync-config',
]);

/**
 * 纯文本通知：有正文、有标题、且正文里没有任何可交互控件。
 * 没有正文的弹窗（如 Mt 这类空壳）不参与，避免把占位弹窗压成 280px。
 */
function isNotice(dialog: HTMLElement, id: string | null, content: Element | null): boolean {
  if (!content) return false;
  if (id && FORM_DIALOG_IDS.has(id)) return false;
  const title = dialog.querySelector('.b3-dialog__header')?.textContent?.trim();
  if (!title) return false;
  return !content.querySelector(INTERACTIVE_SELECTOR);
}

function mark(dialog: HTMLElement): void {
  const content = dialog.querySelector('.b3-dialog__content');
  dialog.setAttribute(ACTIONS_ATTR, dialog.querySelector('.b3-dialog__action:not(.fn__none)') ? 'present' : 'none');
  const id = resolveId(dialog);
  if (id) dialog.setAttribute(ID_ATTR, id);
  else dialog.removeAttribute(ID_ATTR);
  if (isNotice(dialog, id, content)) dialog.setAttribute(NOTICE_ATTR, 'true');
  else dialog.removeAttribute(NOTICE_ATTR);
}

export const dialogIdFeature: ThemeFeature = {
  id: 'dialog-id',
  mount({ root, disposables }) {
    const pending = new Set<HTMLElement>();
    let frame = 0;

    const flush = () => {
      frame = 0;
      for (const dialog of pending) {
        if (root.contains(dialog)) mark(dialog);
      }
      pending.clear();
    };

    const contents = new MutationObserver((records) => {
      for (const { target, attributeName } of records) {
        if (!(target instanceof Element)) continue;
        if (attributeName === 'class' && !target.matches('.b3-dialog__action, .b3-dialog')) continue;
        const dialog = target.closest<HTMLElement>('.b3-dialog');
        if (dialog) pending.add(dialog);
      }
      if (pending.size && !frame) frame = requestAnimationFrame(flush);
    });

    const watch = (dialog: HTMLElement) => {
      contents.observe(dialog, { childList: true, subtree: true, attributeFilter: ['data-key', 'class'] });
      mark(dialog);
    };
    // 插件可能稍后才向已有容器插入弹窗，只在弹窗内部订阅高频的 class 变化。
    const observer = new MutationObserver((records) => {
      for (const { addedNodes } of records) {
        for (const node of addedNodes) {
          if (!(node instanceof HTMLElement) || !root.contains(node)) continue;
          if (node.matches('.b3-dialog')) watch(node);
          if (node.childElementCount) node.querySelectorAll<HTMLElement>('.b3-dialog').forEach(watch);
        }
      }
    });
    observer.observe(root.contains(document.body) ? document.body : root, { childList: true, subtree: true });
    root.querySelectorAll<HTMLElement>('.b3-dialog').forEach(watch);

    disposables.add(
      toDisposable(() => {
        observer.disconnect();
        contents.disconnect();
        pending.clear();
        if (frame) cancelAnimationFrame(frame);
        for (const dialog of root.querySelectorAll<HTMLElement>('.b3-dialog')) {
          dialog.removeAttribute(ID_ATTR);
          dialog.removeAttribute(NOTICE_ATTR);
          dialog.removeAttribute(ACTIONS_ATTR);
        }
      })
    );
  },
};
