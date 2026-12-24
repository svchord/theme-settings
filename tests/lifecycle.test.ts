import { describe, expect, it } from 'vitest';
import { DisposableStore, insertStyle, toDisposable } from '@/lifecycle';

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

describe('DisposableStore', () => {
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
