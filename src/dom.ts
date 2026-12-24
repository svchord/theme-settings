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
