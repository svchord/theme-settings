export interface IDisposable {
  dispose(): void;
}

/** 逐个尝试释放所有项，单项失败不中断其余项，最后以 AggregateError 汇总抛出。 */
export function disposeAll(items: Iterable<IDisposable>): void {
  const errors: unknown[] = [];
  for (const item of items) {
    try {
      item.dispose();
    } catch (error) {
      errors.push(error);
    }
  }
  if (errors.length) throw new AggregateError(errors, errors.map(String).join('、'));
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
    disposeAll(items);
  }

  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.clear();
  }
}

/**
 * 注入一份本插件自有的 <style>，disposable 只移除自己创建的那个节点。
 * 不接管页面已有的同 id 节点，避免清理时误删宿主或其他插件的样式。
 */
export function insertStyle(id: string, css: string): IDisposable {
  const element = document.createElement('style');
  element.id = id;
  element.textContent = css;
  document.head.append(element);
  return toDisposable(() => element.remove());
}

// 只撤销自己仍持有的补丁。继承的方法要删掉临时自有属性，让后续原型更新仍然生效。
export function replaceMethod<T extends object, K extends keyof T>(owner: T, name: K, replacement: T[K]): () => void {
  const previous = Object.getOwnPropertyDescriptor(owner, name);
  const original = owner[name];
  if (typeof original !== 'function' || typeof replacement !== 'function') throw new TypeError(String(name));
  // 后装的插件可能持有这个函数，卸载后即使它继续调用，也只转发给原方法。
  let current = replacement;
  const installed = function (this: unknown, ...args: unknown[]) {
    return Reflect.apply(current, this, args);
  };
  Object.defineProperty(owner, name, {
    value: installed,
    configurable: previous?.configurable ?? true,
    enumerable: previous?.enumerable ?? false,
    writable: previous?.writable ?? true,
  });
  return () => {
    current = original;
    if (Object.getOwnPropertyDescriptor(owner, name)?.value !== installed) return;
    if (previous) Object.defineProperty(owner, name, previous);
    else Reflect.deleteProperty(owner, name);
  };
}
