import { toDisposable, type IDisposable } from './lifecycle';

/*
 * DOM 事件监听的可销毁封装，照 VS Code 的 dom.ts。
 *
 * 不用 AbortSignal：那会成为第二套清理机制，和 DisposableStore 并行，
 * 很容易一半监听靠 signal、一半靠 store，漏掉哪边都不报错。
 */
export function addDisposableListener(
  node: EventTarget,
  type: string,
  handler: (event: Event) => void,
  options?: boolean | AddEventListenerOptions
): IDisposable {
  node.addEventListener(type, handler, options);
  return toDisposable(() => node.removeEventListener(type, handler, options));
}
