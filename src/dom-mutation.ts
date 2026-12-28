export interface MutationInitOptions {
  childList?: boolean;
  attributes?: boolean;
  attributeFilter?: readonly string[];
  attributeOldValue?: boolean;
  characterData?: boolean;
  characterDataOldValue?: boolean;
  subtree?: boolean;
}

export interface MutationWatchOptions extends MutationInitOptions {
  /** 仅作用于 attributes 记录的 JS 侧目标过滤 */
  targetFilter?: string;
  /** 默认 true；传 false 时跳过 record.target 落在 .protyle-wysiwyg 子树内的记录 */
  includeEditor?: boolean;
  onRecords(records: MutationRecord[]): void;
}

export interface MutationWatchHandle {
  /** 与原生 observe 语义一致：同一句柄可同时观察多个 target，同一 target 重复 observe 由原生替换配置 */
  observe(target: Node, overrides?: MutationInitOptions): void;
  /** 返回并清空本句柄尚未投递的待处理记录（应用与回调相同的 JS 过滤），不触发回调 */
  takeRecords(): MutationRecord[];
  /** 等价原生 disconnect：丢弃待投递队列并断开全部 target，句柄之后可继续 observe 复用 */
  disconnect(): void;
  /** 永久销毁句柄（disconnect + 后续 observe 无效）；幂等 */
  dispose(): void;
}

export interface DomChanges {
  /** childList 记录 addedNodes 里的 Element，Set 去重 */
  added: Element[];
  /** childList 记录 removedNodes 里的 Element，Set 去重 */
  removed: Element[];
  /** childList 记录的 target 中属于 Element 的节点，Set 去重 */
  parents: Element[];
  /** attributes 记录的 target（Element），Set 去重 */
  targets: Element[];
}

const INIT_KEYS = [
  'childList',
  'attributes',
  'attributeFilter',
  'attributeOldValue',
  'characterData',
  'characterDataOldValue',
  'subtree',
] as const;

function mergeInit(base: MutationInitOptions, overrides?: MutationInitOptions): MutationObserverInit {
  const config: MutationObserverInit = {};
  for (const key of INIT_KEYS) {
    const value = overrides?.[key] ?? base[key];
    if (value === undefined) continue;
    if (key === 'attributeFilter') config.attributeFilter = [...(value as readonly string[])];
    else (config as Record<string, unknown>)[key] = value;
  }
  return config;
}

function isEditorRecord(record: MutationRecord): boolean {
  const element = record.target instanceof Element ? record.target : record.target.parentElement;
  return Boolean(element?.closest('.protyle-wysiwyg'));
}

export function toDomChanges(records: readonly MutationRecord[]): DomChanges {
  const added = new Set<Element>();
  const removed = new Set<Element>();
  const parents = new Set<Element>();
  const targets = new Set<Element>();
  for (const record of records) {
    if (record.type === 'childList') {
      for (const node of record.addedNodes) if (node instanceof Element) added.add(node);
      for (const node of record.removedNodes) if (node instanceof Element) removed.add(node);
      if (record.target instanceof Element) parents.add(record.target);
    } else if (record.type === 'attributes' && record.target instanceof Element) {
      targets.add(record.target);
    }
  }
  return {
    added: [...added],
    removed: [...removed],
    parents: [...parents],
    targets: [...targets],
  };
}

/** 每个句柄独享一个原生 MutationObserver，范围与批次直接由原生保证。 */
export function watchMutations(options: MutationWatchOptions): MutationWatchHandle {
  const onRecords = options.onRecords;
  const targetFilter = options.targetFilter;
  const includeEditor = options.includeEditor !== false;
  const hasFilter = Boolean(targetFilter) || !includeEditor;
  let disposed = false;

  const filterRecords = (records: MutationRecord[]): MutationRecord[] =>
    records.filter((record) => {
      if (targetFilter && record.type === 'attributes') {
        if (!(record.target instanceof Element && record.target.matches(targetFilter))) return false;
      }
      if (!includeEditor && isEditorRecord(record)) return false;
      return true;
    });

  const observer = new MutationObserver((records) => {
    if (disposed) return;
    if (!hasFilter) {
      onRecords(records);
      return;
    }
    const matched = filterRecords(records);
    if (matched.length) onRecords(matched);
  });

  return {
    observe(target, overrides) {
      if (disposed) return;
      observer.observe(target, mergeInit(options, overrides));
    },
    takeRecords() {
      if (disposed) return [];
      const pending = observer.takeRecords();
      return hasFilter ? filterRecords(pending) : pending;
    },
    disconnect() {
      if (disposed) return;
      observer.disconnect();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      observer.disconnect();
    },
  };
}
