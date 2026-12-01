/*
 * 副作用清理契约，照 VS Code 的 lifecycle.ts 简化。
 *
 * 为什么不是「mount 返回清理函数」：那样每个 feature 得自己记住要撤销什么，
 * 漏一处就残留（曾经漏过注入的 <style> 和 CSS 变量）。注册到 store 后，
 * 卸载时统一回收，结构上不会漏。
 */

export interface IDisposable {
  dispose(): void;
}

/** 把清理函数包成 IDisposable，保证只执行一次。 */
export function toDisposable(fn: () => void): IDisposable {
  let done = false;
  return {
    dispose() {
      if (done) return;
      done = true;
      fn();
    },
  };
}

/**
 * 一组待清理资源的容器。
 *
 * 已 dispose 之后再 add 的值会立即被 dispose——异步回调可能在卸载之后才
 * 注册监听器，不这样处理就会永久泄漏。
 */
export class DisposableStore implements IDisposable {
  private readonly toDispose = new Set<IDisposable>();
  private isDisposed = false;

  get disposed(): boolean {
    return this.isDisposed;
  }

  add<T extends IDisposable>(disposable: T): T {
    if (!disposable) return disposable;
    if (disposable === (this as unknown as IDisposable)) {
      throw new Error('不能把自己注册到自己身上');
    }
    if (this.isDisposed) {
      disposable.dispose();
      return disposable;
    }
    this.toDispose.add(disposable);
    return disposable;
  }

  /** 只清空内容，不标记为已销毁。 */
  clear(): void {
    if (this.toDispose.size === 0) return;
    const items = [...this.toDispose];
    this.toDispose.clear();
    for (const item of items) item.dispose();
  }

  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.clear();
  }
}

/** 共享 <style> 的引用计数：多个使用方都释放后移除。 */
const sharedStyles = new Map<string, { element: HTMLStyleElement; refs: number }>();

/**
 * 注入一份按 id 共享的样式表，返回的 disposable 释放时减计数。
 * 计数归零才真正移除元素，避免多个实例互相抢。
 */
export function insertStyle(id: string, css: string): IDisposable {
  let entry = sharedStyles.get(id);
  if (!entry) {
    const existing = document.getElementById(id);
    const element = existing instanceof HTMLStyleElement ? existing : document.createElement('style');
    if (!existing) {
      element.id = id;
      document.head.append(element);
    }
    element.textContent = css;
    entry = { element, refs: 0 };
    sharedStyles.set(id, entry);
  }
  entry.refs += 1;

  const current = entry;
  return toDisposable(() => {
    current.refs -= 1;
    if (current.refs > 0) return;
    sharedStyles.delete(id);
    current.element.remove();
  });
}
