import { afterEach, describe, expect, it, vi } from 'vitest';
import { watchElements } from '@/dom-elements';
import { toDisposable, type IDisposable } from '@/lifecycle';
import { flushMicrotasks } from './helpers/dom';
import { captureWindowErrors } from './helpers/errors';
import { trackNativeObservers } from './helpers/observers';

const cleanups: IDisposable[] = [];

function mountTracked(options: Parameters<typeof watchElements>[0]) {
  const disposable = watchElements(options);
  cleanups.push(disposable);
  return disposable;
}

function mountSpy() {
  const mounted = new Map<HTMLElement, number>();
  const disposeSpies = new Map<HTMLElement, ReturnType<typeof vi.fn>>();
  const mount = vi.fn((el: HTMLElement) => {
    mounted.set(el, (mounted.get(el) ?? 0) + 1);
    const disposeFn = vi.fn(() => {
      el.removeAttribute('data-mounted-by-test');
    });
    disposeSpies.set(el, disposeFn);
    el.setAttribute('data-mounted-by-test', '1');
    return toDisposable(disposeFn);
  });
  return { mount, mounted, disposeSpies };
}

afterEach(() => {
  while (cleanups.length) cleanups.pop()!.dispose();
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('watchElements', () => {
  it('同步初扫 root 后代中的预存匹配元素，嵌套匹配各挂一次', () => {
    const root = document.createElement('div');
    root.innerHTML = '<section><div class="item" id="one"><div class="item" id="two"></div></div></section>';
    document.body.append(root);
    const { mount, mounted } = mountSpy();

    mountTracked({ root, selector: '.item', mount });

    expect(mount).toHaveBeenCalledTimes(2);
    expect(mounted.get(document.getElementById('one')!)).toBe(1);
    expect(mounted.get(document.getElementById('two')!)).toBe(1);
  });

  it('子树批量新增、父子同时命中不重复挂载，以真实 DOM 状态为准去重', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const { mount } = mountSpy();
    mountTracked({ root, selector: '.item', mount });

    const wrap = document.createElement('div');
    wrap.innerHTML = '<div class="item" id="outer"><span><div class="item" id="inner"></div></span></div>';
    root.append(wrap);
    root.append(document.createElement('template'));
    await flushMicrotasks();

    expect(mount).toHaveBeenCalledTimes(2);
    expect(document.getElementById('outer')!.getAttribute('data-mounted-by-test')).toBe('1');
    expect(document.getElementById('inner')!.getAttribute('data-mounted-by-test')).toBe('1');
  });

  it('同根移动、调序与同批次移出又移入不销毁不重挂；跨批次移出再移入先清旧后挂新', async () => {
    const root = document.createElement('div');
    const left = document.createElement('div');
    const right = document.createElement('div');
    root.append(left, right);
    document.body.append(root);
    const item = document.createElement('div');
    item.className = 'item';
    left.append(item);
    const { mount, disposeSpies } = mountSpy();
    mountTracked({ root, selector: '.item', mount });

    expect(mount).toHaveBeenCalledTimes(1);
    right.append(item);
    left.append(item);
    right.append(item);
    await flushMicrotasks();
    expect(mount).toHaveBeenCalledTimes(1);
    expect(disposeSpies.get(item)).not.toHaveBeenCalled();
    expect(item.parentElement).toBe(right);

    // 同一任务内移出 root 外再移回 root：回调执行时 root.contains 已为 true
    const outside = document.createElement('div');
    outside.append(item);
    right.append(item);
    await flushMicrotasks();
    expect(mount).toHaveBeenCalledTimes(1);
    expect(disposeSpies.get(item)).not.toHaveBeenCalled();

    // 跨批次移出 root 外：清理
    outside.append(item);
    await flushMicrotasks();
    expect(disposeSpies.get(item)).toHaveBeenCalledTimes(1);
    expect(item.hasAttribute('data-mounted-by-test')).toBe(false);

    // 移回：重新挂载
    right.append(item);
    await flushMicrotasks();
    expect(mount).toHaveBeenCalledTimes(2);
  });

  it('祖先整体移除或 innerHTML 清空时清理后代挂载资源', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const wrap = document.createElement('div');
    wrap.innerHTML = '<section><div class="item" id="deep"></div></section>';
    root.append(wrap);
    const { mount, disposeSpies } = mountSpy();
    mountTracked({ root, selector: '.item', mount });

    const deep = document.getElementById('deep')!;
    expect(mount).toHaveBeenCalledTimes(1);

    wrap.innerHTML = '';
    await flushMicrotasks();
    expect(disposeSpies.get(deep)).toHaveBeenCalledTimes(1);

    const next = document.createElement('div');
    next.className = 'item';
    wrap.append(next);
    await flushMicrotasks();
    expect(mount).toHaveBeenCalledTimes(2);

    wrap.remove();
    await flushMicrotasks();
    expect(disposeSpies.get(next)).toHaveBeenCalledTimes(1);
  });

  it('只有显式 attributeFilter 才观察属性；撤销 selector/accept 资格即清理，恢复再挂', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const plain = document.createElement('div');
    root.append(plain);

    const noAttr = mountSpy();
    mountTracked({ root, selector: '.item', mount: noAttr.mount });
    plain.classList.add('item');
    await flushMicrotasks();
    expect(noAttr.mount).not.toHaveBeenCalled();
    cleanups.pop()!.dispose();

    const attrTracked = mountSpy();
    const target = document.createElement('div');
    target.className = 'item';
    target.dataset.on = '0';
    root.append(target);
    mountTracked({
      root,
      selector: '.item',
      attributeFilter: ['data-on'],
      accept: (el) => el.dataset.on === '1',
      mount: attrTracked.mount,
    });
    expect(attrTracked.mount).not.toHaveBeenCalled();

    target.dataset.on = '1';
    await flushMicrotasks();
    expect(attrTracked.mount).toHaveBeenCalledTimes(1);

    target.dataset.on = '0';
    await flushMicrotasks();
    expect(attrTracked.disposeSpies.get(target)).toHaveBeenCalledTimes(1);

    target.dataset.on = '1';
    await flushMicrotasks();
    expect(attrTracked.mount).toHaveBeenCalledTimes(2);
  });

  it('attributeSubtree 只在变动目标子树重查自定义选择器，不动 root 全局 querySelectorAll', async () => {
    const root = document.createElement('div');
    root.innerHTML =
      '<div id="a" class="scope"><div class="item" id="a1"></div></div><div id="b" class="scope"><div class="item" id="b1"></div></div>';
    document.body.append(root);
    const targetA = document.getElementById('a')!;
    const targetB = document.getElementById('b')!;
    const { mount, disposeSpies } = mountSpy();
    mountTracked({
      root,
      selector: '.scope .item',
      attributeFilter: ['class'],
      attributeSubtree: true,
      mount,
    });
    expect(mount).toHaveBeenCalledTimes(2);

    const rootQuery = vi.spyOn(root, 'querySelectorAll');
    const otherSubtreeQuery = vi.spyOn(targetB, 'querySelectorAll');
    rootQuery.mockClear();

    targetA.classList.remove('scope');
    await flushMicrotasks();
    expect(disposeSpies.get(document.getElementById('a1')!)).toHaveBeenCalledTimes(1);
    expect(mount).toHaveBeenCalledTimes(2); // b 的项未重挂

    targetA.classList.add('scope');
    await flushMicrotasks();
    expect(mount).toHaveBeenCalledTimes(3);
    expect(rootQuery).not.toHaveBeenCalled();
    expect(otherSubtreeQuery).not.toHaveBeenCalled();
  });

  it('ignoreSubtree 跳过忽略子树的后代扫描，且移入该子树时已挂载项被清理', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const { mount, disposeSpies } = mountSpy();
    mountTracked({
      root,
      selector: '.item',
      accept: (el) => !el.closest('.editor'),
      ignoreSubtree: (el) => el.classList.contains('editor'),
      mount,
    });

    const editor = document.createElement('div');
    editor.className = 'editor';
    editor.innerHTML = '<div class="item"></div>';
    const editorQuery = vi.spyOn(editor, 'querySelectorAll');
    root.append(editor);
    await flushMicrotasks();
    expect(editorQuery).not.toHaveBeenCalled();
    expect(mount).not.toHaveBeenCalled();

    const item = document.createElement('div');
    item.className = 'item';
    root.append(item);
    await flushMicrotasks();
    expect(mount).toHaveBeenCalledTimes(1);

    editor.append(item);
    await flushMicrotasks();
    expect(disposeSpies.get(item)).toHaveBeenCalledTimes(1);
  });

  it('普通卸载与反复挂卸 20 轮每轮活跃观察器回基线，幂等释放且卸载后追加 .item 无响应', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    const tracker = trackNativeObservers();
    const baseline = tracker.active.size;

    for (let round = 0; round < 20; round++) {
      const count = round === 0 ? 2 : 1; // 首轮同时挂两个 .item，验证多挂载项一次清理契约
      const items = Array.from({ length: count }, () => {
        const item = document.createElement('div');
        item.className = 'item';
        root.append(item);
        return item;
      });
      const { mount, disposeSpies } = mountSpy();
      const disposable = watchElements({ root, selector: '.item', mount });
      expect(mount).toHaveBeenCalledTimes(count);
      expect(tracker.active.size).toBe(baseline + 1);

      disposable.dispose();
      disposable.dispose();
      for (const item of items) {
        expect(disposeSpies.get(item)).toHaveBeenCalledTimes(1);
        expect(item.hasAttribute('data-mounted-by-test')).toBe(false);
      }
      expect(tracker.active.size).toBe(baseline);

      // 卸载后追加真正匹配 selector 的 .item 也不得有响应
      const extra = document.createElement('div');
      extra.className = 'item';
      root.append(extra);
      await flushMicrotasks();
      expect(mount).toHaveBeenCalledTimes(count);
      expect(extra.hasAttribute('data-mounted-by-test')).toBe(false);
      expect(tracker.active.size).toBe(baseline);

      for (const item of items) item.remove();
      extra.remove();
      await flushMicrotasks();
    }
    expect(tracker.active.size).toBe(0);
  });

  it('dispose 时个别释放器抛错仍释放其余全部，抛 AggregateError 且幂等，之后 DOM 变化无响应', async () => {
    const root = document.createElement('div');
    root.innerHTML = '<div class="item" id="i1"></div><div class="item" id="i2"></div><div class="item" id="i3"></div>';
    document.body.append(root);

    const d1 = vi.fn(() => {
      throw new Error('dispose-1-failed');
    });
    const d2 = vi.fn();
    const d3 = vi.fn();
    const mount = vi.fn((el: HTMLElement) => ({
      dispose() {
        if (el.id === 'i1') d1();
        else if (el.id === 'i2') d2();
        else d3();
      },
    }));
    const disposable = watchElements({ root, selector: '.item', mount });

    let thrown: unknown;
    try {
      disposable.dispose();
    } catch (error) {
      thrown = error;
    }
    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).errors).toHaveLength(1);
    expect(d1).toHaveBeenCalledTimes(1);
    expect(d2).toHaveBeenCalledTimes(1);
    expect(d3).toHaveBeenCalledTimes(1);

    expect(() => disposable.dispose()).not.toThrow();
    expect(d1).toHaveBeenCalledTimes(1);
    expect(d2).toHaveBeenCalledTimes(1);
    expect(d3).toHaveBeenCalledTimes(1);

    const laterItem = document.createElement('div');
    laterItem.className = 'item';
    root.append(laterItem);
    await flushMicrotasks();
    expect(mount).toHaveBeenCalledTimes(3);
    expect(mount.mock.calls.some(([el]) => el === laterItem)).toBe(false);
    expect(d2).toHaveBeenCalledTimes(1);
  });

  it('动态批量失格清理时个别 dispose 抛错不漏清其它项也不漏挂健康新项，异常如实报告', async () => {
    const root = document.createElement('div');
    root.innerHTML = '<div class="item" id="old1"></div><div class="item" id="old2"></div><div id="fresh"></div>';
    document.body.append(root);

    const old1Dispose = vi.fn(() => {
      throw new Error('stale-dispose-failed');
    });
    const old2Dispose = vi.fn();
    const freshDispose = vi.fn();
    const mount = vi.fn((el: HTMLElement) => ({
      dispose() {
        if (el.id === 'old1') old1Dispose();
        else if (el.id === 'old2') old2Dispose();
        else freshDispose();
      },
    }));
    const disposable = watchElements({ root, selector: '.item', attributeFilter: ['class'], mount });
    cleanups.push(disposable);

    const errors = await captureWindowErrors(async () => {
      document.getElementById('old1')!.classList.remove('item');
      document.getElementById('old2')!.classList.remove('item');
      document.getElementById('fresh')!.classList.add('item');
      await flushMicrotasks();
    });

    expect(old1Dispose).toHaveBeenCalledTimes(1);
    expect(old2Dispose).toHaveBeenCalledTimes(1);
    expect(mount).toHaveBeenCalledTimes(3);
    expect(freshDispose).not.toHaveBeenCalled();
    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toBe('stale-dispose-failed');

    expect(() => disposable.dispose()).not.toThrow();
    expect(old1Dispose).toHaveBeenCalledTimes(1);
    expect(old2Dispose).toHaveBeenCalledTimes(1);
    expect(freshDispose).toHaveBeenCalledTimes(1);
  });

  it('动态批次中个别 mount 失败不影响同批健康项，失败项不入表且后续可正常挂载', async () => {
    const root = document.createElement('div');
    document.body.append(root);
    let failBad = true;
    const disposeSpies = new Map<string, ReturnType<typeof vi.fn>>();
    const mount = vi.fn((el: HTMLElement) => {
      if (el.id === 'b2' && failBad) throw new Error('mount-b2-failed');
      const disposeFn = vi.fn();
      disposeSpies.set(el.id, disposeFn);
      return toDisposable(disposeFn);
    });
    const disposable = watchElements({ root, selector: '.item', mount });
    cleanups.push(disposable);

    const batch = document.createElement('div');
    batch.innerHTML =
      '<div class="item" id="b1"></div><div class="item" id="b2"></div><div class="item" id="b3"></div>';
    const errors = await captureWindowErrors(async () => {
      root.append(batch);
      await flushMicrotasks();
    });

    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toBe('mount-b2-failed');
    expect(mount).toHaveBeenCalledTimes(3);
    expect(disposeSpies.has('b1')).toBe(true);
    expect(disposeSpies.has('b2')).toBe(false);
    expect(disposeSpies.has('b3')).toBe(true);

    const secondErrors = await captureWindowErrors(async () => {
      failBad = false;
      const b2 = document.getElementById('b2')!;
      b2.remove();
      root.append(b2);
      await flushMicrotasks();
    });
    expect(secondErrors).toHaveLength(0);
    expect(mount.mock.calls.filter(([el]) => el.id === 'b2')).toHaveLength(2);
    expect(mount.mock.calls.filter(([el]) => el.id === 'b1')).toHaveLength(1);
    expect(mount.mock.calls.filter(([el]) => el.id === 'b3')).toHaveLength(1);

    expect(() => disposable.dispose()).not.toThrow();
    expect(disposeSpies.get('b1')!).toHaveBeenCalledTimes(1);
    expect(disposeSpies.get('b2')!).toHaveBeenCalledTimes(1);
    expect(disposeSpies.get('b3')!).toHaveBeenCalledTimes(1);
  });

  it('root 只是扫描范围不作为挂载对象：属性 target 为 root 不挂自己，attributeSubtree 仍重查子树', async () => {
    const root = document.createElement('div');
    root.className = 'item';
    root.innerHTML = '<div class="item" id="child"></div>';
    document.body.append(root);

    const mount = vi.fn(() => toDisposable(() => undefined));
    const d1 = watchElements({ root, selector: '.item', attributeFilter: ['class'], mount });
    expect(mount).toHaveBeenCalledTimes(1);
    expect(mount).toHaveBeenCalledWith(document.getElementById('child'));

    mount.mockClear();
    root.classList.add('changed');
    await flushMicrotasks();
    expect(mount).not.toHaveBeenCalled();
    d1.dispose();

    // root2 自身匹配选择器（.item）仍不挂；attributeSubtree 重查子树补挂新符合条件的 .scope .inner 子项
    const root2 = document.createElement('div');
    root2.className = 'item';
    root2.innerHTML = '<div class="inner" id="inner2"></div>';
    document.body.append(root2);
    const mount2 = vi.fn(() => toDisposable(() => undefined));
    const d2 = watchElements({
      root: root2,
      selector: '.item, .scope .inner',
      attributeFilter: ['class'],
      attributeSubtree: true,
      mount: mount2,
    });
    expect(mount2).not.toHaveBeenCalled();
    cleanups.push(d2);

    root2.classList.add('scope');
    await flushMicrotasks();
    expect(mount2).toHaveBeenCalledTimes(1);
    expect(mount2).toHaveBeenCalledWith(document.getElementById('inner2'));
  });

  it('初扫 mount 抛错时不留残余监听与已挂载项，全部清理后抛出原错误', async () => {
    const root = document.createElement('div');
    root.innerHTML = '<div class="item" id="ok"></div><div class="item" id="bad"></div>';
    document.body.append(root);
    const { mount, disposeSpies } = mountSpy();
    const flakyMount = vi.fn((el: HTMLElement) => {
      if (el.id === 'bad') throw new Error('mount-failed');
      return mount(el);
    });

    expect(() => watchElements({ root, selector: '.item', mount: flakyMount })).toThrow('mount-failed');
    expect(disposeSpies.get(document.getElementById('ok')!)!).toHaveBeenCalledTimes(1);
    expect(document.getElementById('ok')!.hasAttribute('data-mounted-by-test')).toBe(false);

    // 抛错清理后内部 observer 已断开：后续 DOM 变化不会调用 mount
    const extra = document.createElement('div');
    extra.className = 'item';
    root.append(extra);
    await flushMicrotasks();
    expect(flakyMount).toHaveBeenCalledTimes(2);
  });
});
