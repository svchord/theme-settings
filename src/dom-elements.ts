import { disposeAll, toDisposable, type IDisposable } from './lifecycle';
import { watchMutations } from './dom-mutation';

export interface WatchElementsOptions {
  root: HTMLElement;
  selector: string;
  /** 显式给出才观察这些属性变化；不给则只观察 childList */
  attributeFilter?: readonly string[];
  accept?: (el: HTMLElement) => boolean;
  /** 选择器依赖目标祖先属性时开启：属性变化同时重查该目标子树；默认只检查目标自身 */
  attributeSubtree?: boolean;
  /** 新增节点命中时跳过其内部后代扫描（仍检查节点自身并清理失格旧项），避免扫编辑器大子树 */
  ignoreSubtree?: (el: HTMLElement) => boolean;
  mount(el: HTMLElement): IDisposable;
}

function appendError(errors: unknown[], error: unknown): void {
  if (error instanceof AggregateError) errors.push(...error.errors);
  else errors.push(error);
}

/**
 * 按 selector 跟踪 root 后代元素生命周期的最小挂载器：
 * 同一 Element 只保留一份挂载资源，在 root 内移动/调序不重建，离开 root 或失格时清理。
 */
export function watchElements(options: WatchElementsOptions): IDisposable {
  const { root, selector, attributeFilter, accept, attributeSubtree, ignoreSubtree, mount } = options;
  const mounted = new Map<HTMLElement, IDisposable>();
  let disposed = false;

  // root 只是扫描范围本身，不作为待挂载目标。
  const valid = (el: HTMLElement): boolean =>
    el !== root && root.contains(el) && el.matches(selector) && (!accept || accept(el));

  const collectSubtree = (el: HTMLElement, into: Set<HTMLElement>): void => {
    into.add(el);
    if (ignoreSubtree?.(el)) return;
    for (const child of el.querySelectorAll(selector)) if (child instanceof HTMLElement) into.add(child);
  };

  const reconcile = (candidates: Iterable<HTMLElement>): unknown[] => {
    const errors: unknown[] = [];
    if (disposed) return errors;

    // 先把失格项从表中摘出再统一尝试释放，单项抛错不漏清其它项。
    const stale: IDisposable[] = [];
    for (const [el, disposable] of mounted) {
      if (valid(el)) continue;
      mounted.delete(el);
      stale.push(disposable);
    }
    try {
      disposeAll(stale);
    } catch (error) {
      appendError(errors, error);
    }

    for (const el of candidates) {
      if (disposed) break;
      if (mounted.has(el) || !valid(el)) continue;
      try {
        const instance = mount(el);
        if (disposed) {
          instance.dispose();
          break;
        }
        mounted.set(el, instance);
      } catch (error) {
        // 失败项不进 mounted；同批健康节点继续挂载，异常在批次末尾抛出。
        errors.push(error);
      }
    }
    return errors;
  };

  const handle = watchMutations({
    childList: true,
    subtree: true,
    ...(attributeFilter ? { attributes: true, attributeFilter: [...attributeFilter] } : {}),
    onRecords(records) {
      if (disposed) return;
      const candidates = new Set<HTMLElement>();
      for (const record of records) {
        if (record.type === 'childList') {
          for (const node of record.addedNodes) {
            if (node instanceof HTMLElement) collectSubtree(node, candidates);
          }
        } else if (record.type === 'attributes' && record.target instanceof HTMLElement) {
          if (attributeSubtree && !ignoreSubtree?.(record.target)) collectSubtree(record.target, candidates);
          else candidates.add(record.target);
        }
      }
      const errors = reconcile(candidates);
      if (errors.length === 1) throw errors[0];
      if (errors.length > 1) throw new AggregateError(errors, errors.map(String).join('、'));
    },
  });

  const dispose = toDisposable(() => {
    disposed = true;
    handle.dispose();
    const resources = [...mounted.values()];
    mounted.clear();
    disposeAll(resources);
  });

  handle.observe(root);
  try {
    const initial = new Set<HTMLElement>();
    for (const el of root.querySelectorAll(selector)) if (el instanceof HTMLElement) initial.add(el);
    const errors = reconcile(initial);
    if (errors.length) throw errors[0];
  } catch (error) {
    try {
      dispose.dispose();
    } catch {
      // 回滚释放若再失败不掩盖触发回滚的原始挂载错误。
    }
    throw error;
  }
  return dispose;
}
