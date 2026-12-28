import { toDisposable, type IDisposable } from './lifecycle';

/*
 * feature 内的 DOM 监听统一返回 IDisposable，交给 DisposableStore 集中回收，
 * 避免 feature 里一部分监听靠 disposable、一部分手写 removeEventListener 漏清理。
 * 一次性自包含浮层可用 AbortController 批量解绑自己的监听，不进 feature 的 store。
 */
export function addDisposableListener<E extends Event = Event>(
  node: EventTarget,
  type: string,
  handler: (event: E) => void,
  options?: boolean | AddEventListenerOptions
): IDisposable {
  const listener = handler as (event: Event) => void;
  node.addEventListener(type, listener, options);
  return toDisposable(() => node.removeEventListener(type, listener, options));
}

/** 只恢复仍由插件持有的内联写入（宿主中途改过或加了 priority 就不覆盖），保留接管前的值与 !important。 */
export function ownedStyles(style: CSSStyleDeclaration) {
  const properties = new Map<string, { before: string; priority: string; written: string }>();
  return {
    write(name: string, value: string) {
      const current = style.getPropertyValue(name);
      const priority = style.getPropertyPriority(name);
      const previous = properties.get(name);
      if (previous && (current !== previous.written || priority)) return;
      if (current === value && !priority) return;
      style.setProperty(name, value);
      if (previous) previous.written = value;
      else properties.set(name, { before: current, priority, written: value });
    },
    restore() {
      for (const [name, { before, priority, written }] of properties) {
        if (style.getPropertyValue(name) === written && !style.getPropertyPriority(name)) {
          style.setProperty(name, before, priority);
        }
      }
    },
  };
}
