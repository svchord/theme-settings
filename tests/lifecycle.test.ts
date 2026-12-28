import { describe, expect, it } from 'vitest';
import { DisposableStore, disposeAll, insertStyle, replaceMethod, toDisposable } from '@/lifecycle';

describe('disposeAll', () => {
  it('接受任意 Iterable，单项抛错继续释放其余项并以 AggregateError 汇总全部错误', () => {
    const calls: string[] = [];
    function* items() {
      yield toDisposable(() => {
        throw new Error('e1');
      });
      yield toDisposable(() => calls.push('middle'));
      yield toDisposable(() => {
        throw new Error('e2');
      });
      yield toDisposable(() => calls.push('last'));
    }
    let thrown: unknown;
    try {
      disposeAll(items());
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).errors).toHaveLength(2);
    expect(calls).toEqual(['middle', 'last']);
    expect(() => disposeAll([])).not.toThrow();
  });
});

describe('toDisposable', () => {
  it('只执行一次', () => {
    let count = 0;
    const d = toDisposable(() => {
      count += 1;
    });
    d.dispose();
    d.dispose();
    expect(count).toBe(1);
  });
});

it('继承的方法还原为原型查找，后装的其他补丁不被覆盖', () => {
  class Host {
    run() {
      return 0;
    }
  }
  const host = new Host();
  const restore = replaceMethod(host, 'run', () => 1);
  expect(host.run()).toBe(1);
  restore();
  expect(Object.hasOwn(host, 'run')).toBe(false);
  const undo = replaceMethod(host, 'run', () => 2);
  host.run = () => 3;
  undo();
  expect(host.run()).toBe(3);
});

describe('DisposableStore', () => {
  it('后装包装器保留的旧方法在卸载后转发原参数、返回值和 this', () => {
    const host = {
      n: 2,
      run(x: number) {
        return this.n + x;
      },
    };
    const undo = replaceMethod(host, 'run', () => 10);
    const inner = host.run;
    host.run = function (x) {
      return 2 * inner.call(this, x);
    };
    expect(host.run(3)).toBe(20);
    undo();
    expect(host.run(3)).toBe(10);
  });

  it('清理抛错后继续释放其余资源，结束时统一报告', () => {
    const store = new DisposableStore();
    const calls: string[] = [];
    store.add(
      toDisposable(() => {
        throw new Error('failed');
      })
    );
    store.add(toDisposable(() => calls.push('last')));
    expect(() => store.dispose()).toThrow('failed');
    expect(calls).toEqual(['last']);
    store.dispose();
  });
  it('dispose 时清空所有注册项', () => {
    const calls: string[] = [];
    const store = new DisposableStore();
    store.add(toDisposable(() => calls.push('a')));
    store.add(toDisposable(() => calls.push('b')));
    store.dispose();
    expect(calls.sort()).toEqual(['a', 'b']);
  });

  it('已 dispose 后再 add 会立即 dispose', () => {
    const store = new DisposableStore();
    store.dispose();
    let called = false;
    store.add(
      toDisposable(() => {
        called = true;
      })
    );
    expect(called).toBe(true);
    expect(store.disposed).toBe(true);
  });

  it('dispose 幂等', () => {
    let count = 0;
    const store = new DisposableStore();
    store.add(
      toDisposable(() => {
        count += 1;
      })
    );
    store.dispose();
    store.dispose();
    expect(count).toBe(1);
  });

  it('clear 只清内容，不标记已销毁', () => {
    const calls: string[] = [];
    const store = new DisposableStore();
    store.add(toDisposable(() => calls.push('a')));
    store.clear();
    expect(calls).toEqual(['a']);
    expect(store.disposed).toBe(false);
    store.add(toDisposable(() => calls.push('b')));
    store.dispose();
    expect(calls).toEqual(['a', 'b']);
  });
});

describe('insertStyle', () => {
  it('只移除自己创建的节点，重复释放互不影响', () => {
    document.head.innerHTML = '';
    const a = insertStyle('test-style', '.x{color:red}');
    const b = insertStyle('test-style', '.y{color:blue}');
    expect(document.querySelectorAll('#test-style')).toHaveLength(2);
    a.dispose();
    a.dispose();
    expect(document.querySelectorAll('#test-style')).toHaveLength(1);
    expect(document.querySelector('#test-style')?.textContent).toBe('.y{color:blue}');
    b.dispose();
    expect(document.querySelectorAll('#test-style')).toHaveLength(0);
  });

  it('不覆盖也不删除页面已有的同 id 样式', () => {
    document.head.innerHTML = '';
    const existing = document.createElement('style');
    existing.id = 'foreign-style';
    existing.textContent = '.host{color:green}';
    document.head.append(existing);
    const handle = insertStyle('foreign-style', '.plugin{color:red}');
    expect(existing.textContent).toBe('.host{color:green}');
    handle.dispose();
    expect(existing.isConnected).toBe(true);
    expect(existing.textContent).toBe('.host{color:green}');
  });
});
