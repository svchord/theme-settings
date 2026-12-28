import { afterEach, describe, expect, it, vi } from 'vitest';
import { toDomChanges, watchMutations, type MutationInitOptions } from '@/dom-mutation';
import { selectFeature } from '@/features/select';
import { switchFeature } from '@/features/switch';
import { DisposableStore, type IDisposable } from '@/lifecycle';
import { flushMicrotasks } from './helpers/dom';
import { captureWindowErrors } from './helpers/errors';
import { trackNativeObservers } from './helpers/observers';

const disposables = new DisposableStore();

function track<T extends { dispose(): void }>(value: T): T {
  disposables.add(value as IDisposable);
  return value;
}

function spyRecords(init: MutationInitOptions & { targetFilter?: string; includeEditor?: boolean }) {
  const batches: MutationRecord[][] = [];
  const handle = track(
    watchMutations({
      ...init,
      onRecords(records) {
        batches.push(records);
      },
    })
  );
  return { handle, batches };
}

describe('watchMutations 薄原生句柄', () => {
  afterEach(() => {
    disposables.clear();
    document.body.replaceChildren();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('每个句柄独享一个原生实例：同目标多句柄各自接收，disconnect 不影响他句柄且可复用', async () => {
    const tracker = trackNativeObservers();

    const el = document.createElement('div');
    document.body.append(el);
    const first = spyRecords({ attributes: true, attributeFilter: ['class'] });
    const second = spyRecords({ attributes: true, attributeFilter: ['class'] });
    first.handle.observe(el);
    second.handle.observe(el);
    expect(tracker.created()).toBe(2);

    el.className = 'a';
    await flushMicrotasks();
    expect(first.batches).toHaveLength(1);
    expect(second.batches).toHaveLength(1);

    first.handle.disconnect();
    el.className = 'b';
    await flushMicrotasks();
    expect(first.batches).toHaveLength(1);
    expect(second.batches).toHaveLength(2);

    first.handle.observe(el);
    el.className = 'c';
    await flushMicrotasks();
    expect(first.batches).toHaveLength(2);
    expect(second.batches).toHaveLength(3);

    first.handle.dispose();
    el.className = 'd';
    await flushMicrotasks();
    expect(first.batches).toHaveLength(2);
    expect(second.batches).toHaveLength(4);
  });

  it('同句柄多 target 合并 base 与 overrides（区分 false 与未给），attributeFilter 复制为可变数组', async () => {
    const frozen = Object.freeze(['class']);
    const observeSpy = vi.spyOn(MutationObserver.prototype, 'observe');
    const a = document.createElement('div');
    const b = document.createElement('div');
    document.body.append(a, b);

    const { handle, batches } = spyRecords({ childList: true, subtree: true });
    handle.observe(a);
    handle.observe(b, { childList: false, attributes: true, attributeFilter: frozen });

    const calls = observeSpy.mock.calls.filter(([target]) => target === a || target === b);
    expect(calls[0]![1]).toEqual({ childList: true, subtree: true });
    expect(calls[1]![1]).toEqual({
      childList: false,
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
    });
    expect(calls[1]![1]!.attributeFilter).not.toBe(frozen);
    expect(() => calls[1]![1]!.attributeFilter!.push('title')).not.toThrow();

    a.append(document.createElement('i'));
    b.className = 'b-on';
    b.title = 'not-observed';
    b.append(document.createElement('u')); // b 的 childList 已被 overrides 关掉
    await flushMicrotasks();

    const all = batches.flat();
    expect(all.some((r) => r.type === 'childList' && r.target === a)).toBe(true);
    expect(all.some((r) => r.target === b && r.type === 'attributes' && r.attributeName === 'class')).toBe(true);
    expect(all.some((r) => r.target === b && (r.type === 'childList' || r.attributeName === 'title'))).toBe(false);
  });

  it('精确 attributeFilter、attributeOldValue 与 characterData 原样支持', async () => {
    const el = document.createElement('div');
    el.className = 'start';
    const text = document.createTextNode('before');
    el.append(text);
    document.body.append(el);

    const { handle, batches } = spyRecords({
      subtree: true,
      attributes: true,
      attributeFilter: ['class'],
      attributeOldValue: true,
      characterData: true,
      characterDataOldValue: true,
    });
    handle.observe(el);

    el.className = 'end';
    el.title = 'ignored';
    text.data = 'after';
    await flushMicrotasks();

    expect(batches).toHaveLength(1);
    const attr = batches[0]!.filter((r) => r.type === 'attributes');
    expect(attr).toHaveLength(1);
    expect(attr[0]).toMatchObject({ attributeName: 'class', oldValue: 'start', target: el });
    const chars = batches[0]!.filter((r) => r.type === 'characterData');
    expect(chars).toHaveLength(1);
    expect(chars[0]).toMatchObject({ oldValue: 'before', target: text });
  });

  it('attributeFilter 未写 attributes 时由原生隐含 attributes: true', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const { handle, batches } = spyRecords({ childList: true, attributeFilter: ['style'] });
    handle.observe(el);

    el.setAttribute('style', 'color: red');
    el.title = 'nope';
    await flushMicrotasks();

    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(1);
    expect(batches[0]![0]).toMatchObject({ type: 'attributes', attributeName: 'style' });
  });

  it('原生参数校验直接抛 TypeError，不静默纠正非法配置', () => {
    const el = document.createElement('div');
    const empty = spyRecords({});
    expect(() => empty.handle.observe(el)).toThrow(TypeError);

    const badOldValue = spyRecords({ attributes: false, attributeOldValue: true });
    expect(() => badOldValue.handle.observe(el)).toThrow(TypeError);

    const badFilter = spyRecords({ childList: true, attributes: false, attributeFilter: ['class'] });
    expect(() => badFilter.handle.observe(el)).toThrow(TypeError);
  });

  it('targetFilter 只过滤 attributes 记录，宿主摘掉 b3-switch 的 input 也能收到', async () => {
    const { handle, batches } = spyRecords({
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['class'],
      targetFilter: 'input',
    });
    handle.observe(document.body);

    const div = document.createElement('div');
    document.body.append(div);
    div.className = 'changed';
    const input = document.createElement('input');
    input.className = 'b3-switch';
    div.append(input);
    await flushMicrotasks();
    batches.length = 0;

    input.classList.remove('b3-switch');
    div.className = 'again';
    await flushMicrotasks();

    expect(batches).toHaveLength(1);
    expect(batches[0]!.map((r) => r.target)).toEqual([input]);
    expect(toDomChanges(batches[0]!)).toMatchObject({ targets: [input] });
  });

  it('includeEditor: false 跳过 .protyle-wysiwyg 子树内的记录（含文本节点），过滤后空批不回调', async () => {
    document.body.innerHTML = '<div class="protyle-wysiwyg"><p id="block">text</p></div><div id="outside"></div>';
    const onRecords = vi.fn();
    const handle = track(
      watchMutations({
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        includeEditor: false,
        onRecords,
      })
    );
    handle.observe(document.body);

    const block = document.querySelector<HTMLElement>('#block')!;
    block.firstChild!.textContent = 'edited';
    block.className = 'in-editor';
    block.append(document.createElement('span'));
    await flushMicrotasks();
    expect(onRecords).not.toHaveBeenCalled();

    const outside = document.querySelector<HTMLElement>('#outside')!;
    outside.className = 'external';
    const added = document.createElement('span');
    outside.append(added);
    await flushMicrotasks();
    expect(onRecords).toHaveBeenCalledTimes(1);
    expect(toDomChanges(onRecords.mock.calls[0]![0])).toEqual({
      added: [added],
      removed: [],
      parents: [outside],
      targets: [outside],
    });
  });

  it('toDomChanges 的 added/removed/parents/targets 去重且只收 Element', async () => {
    const host = document.createElement('div');
    const b = document.createElement('b');
    host.append(b);
    document.body.append(host);

    const { handle, batches } = spyRecords({ subtree: true, childList: true, attributes: true });
    handle.observe(document.body);

    const a = document.createElement('span');
    const d = document.createElement('i');
    host.append(a, document.createTextNode('text'), d);
    a.className = 'one';
    a.className = 'two';
    host.removeChild(b);
    await flushMicrotasks();

    expect(batches).toHaveLength(1);
    expect(toDomChanges(batches[0]!)).toEqual({
      added: [a, d],
      removed: [b],
      parents: [host],
      targets: [a],
    });
  });

  it('takeRecords 返回过滤后的 MutationRecord[]，不触发回调，不影响其他句柄', async () => {
    const wrap = document.createElement('div');
    wrap.innerHTML = '<input><div></div>';
    document.body.append(wrap);
    const input = wrap.querySelector('input')!;
    const div = wrap.querySelector('div')!;

    const onRecords = vi.fn();
    const handle = track(
      watchMutations({
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['class'],
        targetFilter: 'input',
        onRecords,
      })
    );
    handle.observe(wrap);
    const other = spyRecords({ subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
    other.handle.observe(wrap);

    input.className = 'in';
    div.className = 'out';
    wrap.append(document.createElement('span'));

    const taken = handle.takeRecords();
    expect(Array.isArray(taken)).toBe(true);
    expect(taken.every((r) => r instanceof MutationRecord)).toBe(true);
    expect(taken.some((r) => r.type === 'childList')).toBe(true);
    expect(taken.some((r) => r.target === input && r.type === 'attributes')).toBe(true);
    expect(taken.some((r) => r.target === div)).toBe(false);

    await flushMicrotasks();
    expect(onRecords).not.toHaveBeenCalled();
    expect(handle.takeRecords()).toEqual([]);
    expect(other.batches.length).toBeGreaterThan(0);
    expect(other.batches.flat().some((r) => r.target === div && r.type === 'attributes')).toBe(true);
  });

  it('disconnect 不同步回调且直接丢弃多目标 pending（含 B 的 pending），句柄可复用', async () => {
    const a = document.createElement('div');
    const b = document.createElement('div');
    document.body.append(a, b);
    const onRecords = vi.fn();
    const handle = track(watchMutations({ childList: true, onRecords }));
    handle.observe(a);
    handle.observe(b);

    a.append(document.createElement('i'));
    b.append(document.createElement('b'));
    handle.disconnect();
    expect(onRecords).not.toHaveBeenCalled();

    await flushMicrotasks();
    expect(onRecords).not.toHaveBeenCalled();

    handle.observe(a);
    const later = document.createElement('u');
    a.append(later);
    await flushMicrotasks();
    expect(onRecords).toHaveBeenCalledTimes(1);
    expect(onRecords.mock.calls[0]![0][0].addedNodes[0]).toBe(later);
  });

  it('dispose 首次确实断开原生实例且幂等，之后 observe 不重新注册且写 DOM 无响应', async () => {
    const observeSpy = vi.spyOn(MutationObserver.prototype, 'observe');
    const disconnectSpy = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const el = document.createElement('div');
    document.body.append(el);
    const onRecords = vi.fn();
    const handle = track(watchMutations({ childList: true, onRecords }));
    handle.observe(el);

    const instance = observeSpy.mock.instances[0]!;
    expect(observeSpy).toHaveBeenCalledTimes(1);
    expect(disconnectSpy.mock.instances.filter((item) => item === instance)).toHaveLength(0);

    expect(handle.dispose()).toBeUndefined();
    expect(disconnectSpy.mock.instances.filter((item) => item === instance)).toHaveLength(1);

    handle.dispose();
    handle.disconnect();
    expect(disconnectSpy.mock.instances.filter((item) => item === instance)).toHaveLength(1);

    handle.observe(el);
    expect(observeSpy).toHaveBeenCalledTimes(1);
    expect(observeSpy.mock.instances.filter((item) => item === instance)).toHaveLength(1);

    el.append(document.createElement('span'));
    expect(handle.takeRecords()).toEqual([]);
    await flushMicrotasks();
    expect(onRecords).not.toHaveBeenCalled();
    expect(observeSpy).toHaveBeenCalledTimes(1);
    expect(disconnectSpy.mock.instances.filter((item) => item === instance)).toHaveLength(1);
  });

  it('回归：A 中子节点改属性后同任务移入 B，先投递仅 A 收到；移入 B 后再改属性仅 B 收到', async () => {
    const a = document.createElement('div');
    const b = document.createElement('div');
    const inner = document.createElement('span');
    inner.className = 'start';
    a.append(inner);
    document.body.append(a, b);

    const init = { subtree: true, attributes: true, attributeFilter: ['class'], attributeOldValue: true };
    const aSub = spyRecords(init);
    const bSub = spyRecords(init);
    aSub.handle.observe(a);
    bSub.handle.observe(b);

    inner.className = 'in-a';
    b.append(inner);
    await flushMicrotasks();

    expect(aSub.batches).toHaveLength(1);
    expect(aSub.batches[0]).toHaveLength(1);
    expect(aSub.batches[0]![0]).toMatchObject({ target: inner, attributeName: 'class', oldValue: 'start' });
    expect(bSub.batches).toHaveLength(0);

    // Chromium 临时子树注册在投递前仍会捕获移动后的写入，jsdom 只留移出前记录；先投递第一批再写第二次以隔离两种归属。
    inner.className = 'in-b';
    await flushMicrotasks();

    expect(aSub.batches).toHaveLength(1);
    expect(bSub.batches).toHaveLength(1);
    expect(bSub.batches[0]).toHaveLength(1);
    expect(bSub.batches[0]![0]).toMatchObject({ target: inner, attributeName: 'class', oldValue: 'in-a' });
  });

  it('回归：同句柄 observe 祖孙两个目标，单次变更只产生一条记录一次回调', async () => {
    const grand = document.createElement('div');
    const child = document.createElement('div');
    grand.append(child);
    document.body.append(grand);
    const { handle, batches } = spyRecords({ childList: true, subtree: true });
    handle.observe(grand);
    handle.observe(child, { childList: true, subtree: true });

    const added = document.createElement('span');
    child.append(added);
    await flushMicrotasks();

    expect(batches).toHaveLength(1);
    expect(batches[0]).toHaveLength(1);
    expect(batches[0]![0]).toMatchObject({ type: 'childList', target: child });
    expect(batches[0]![0]!.addedNodes[0]).toBe(added);
  });

  it('回归：订阅前历史与首位订阅者仍 pending 的旧批次不投递给后订阅者，后续变更两者各收一次', async () => {
    const el = document.createElement('div');
    el.className = 'initial';
    document.body.append(el);
    el.className = 'before-first'; // 任何句柄订阅前的历史变更

    const { handle: first, batches: firstBatches } = spyRecords({
      attributes: true,
      attributeFilter: ['class'],
      attributeOldValue: true,
    });
    first.observe(el);
    el.className = 'pending-change'; // 第一条变更仍 pending（未 flush）

    // 第一条记录仍在 pending 时才注册第二个同配置句柄
    const { handle: second, batches: secondBatches } = spyRecords({
      attributes: true,
      attributeFilter: ['class'],
      attributeOldValue: true,
    });
    second.observe(el);
    el.className = 'after-second';
    await flushMicrotasks();

    const firstRecords = firstBatches.flat();
    expect(firstRecords.map((r) => [r.target, r.oldValue])).toEqual([
      [el, 'before-first'],
      [el, 'pending-change'],
    ]);
    const secondRecords = secondBatches.flat();
    expect(secondRecords).toHaveLength(1);
    expect(secondRecords[0]).toMatchObject({ target: el, oldValue: 'pending-change' });
  });

  it('回归：一个原生实例观察 100 个目标，disconnect 只调用一次原生断开且不逐个重绑', () => {
    const observeSpy = vi.spyOn(MutationObserver.prototype, 'observe');
    const disconnectSpy = vi.spyOn(MutationObserver.prototype, 'disconnect');
    const targets = Array.from({ length: 100 }, () => {
      const node = document.createElement('div');
      document.body.append(node);
      return node;
    });

    const handle = track(watchMutations({ childList: true, onRecords: () => undefined }));
    for (const target of targets) handle.observe(target);

    expect(observeSpy).toHaveBeenCalledTimes(100);
    const instances = new Set(observeSpy.mock.instances);
    expect(instances.size).toBe(1);
    const instance = [...instances][0]!;

    handle.disconnect();
    expect(disconnectSpy.mock.instances.filter((item) => item === instance)).toHaveLength(1);
    expect(observeSpy).toHaveBeenCalledTimes(100);
  });

  it('原生隔离不同句柄的回调异常：一个句柄抛错不影响另一个句柄收到记录', async () => {
    const el = document.createElement('div');
    document.body.append(el);
    const added = document.createElement('span');
    const healthy = spyRecords({ childList: true });
    const failing = track(
      watchMutations({
        childList: true,
        onRecords() {
          throw new Error('observer-boom');
        },
      })
    );

    const errors = await captureWindowErrors(async () => {
      failing.observe(el);
      healthy.handle.observe(el);
      el.append(added);
      await flushMicrotasks();
    });

    expect(healthy.batches).toHaveLength(1);
    expect(healthy.batches[0]![0]!.addedNodes[0]).toBe(added);
    expect(errors).toHaveLength(1);
    expect((errors[0] as Error).message).toBe('observer-boom');
  });

  it('select 与 switch 共存：动态增删互不干扰，dispose 后 DOM 与原生 select 全部还原', async () => {
    document.body.innerHTML = `
      <label><input class="b3-switch" type="checkbox"></label>
      <label><select class="b3-select"><option value="a">A</option></select></label>
    `;
    const firstSwitch = document.querySelector<HTMLInputElement>('.b3-switch')!;
    const firstSelect = document.querySelector<HTMLSelectElement>('.b3-select')!;

    switchFeature.mount({ root: document.documentElement, options: {}, disposables });
    selectFeature.mount({ root: document.documentElement, options: {}, disposables });

    expect(document.querySelectorAll('.theme-switch')).toHaveLength(1);
    expect(document.querySelectorAll('.theme-select-trigger')).toHaveLength(1);
    expect(firstSwitch.style.getPropertyValue('anchor-name')).toMatch(/^--ts-switch-\d+$/);
    expect(firstSwitch.parentElement!.style.position).toBe('relative');

    const secondSwitch = document.createElement('input');
    secondSwitch.className = 'b3-switch';
    secondSwitch.type = 'checkbox';
    const secondSelect = document.createElement('select');
    secondSelect.className = 'b3-select';
    secondSelect.append(new Option('B', 'b'));
    const host = document.createElement('div');
    host.append(secondSwitch, secondSelect);
    document.body.append(host);
    await flushMicrotasks();

    expect(document.querySelectorAll('.theme-switch')).toHaveLength(2);
    expect(document.querySelectorAll('.theme-select-trigger')).toHaveLength(2);

    secondSelect.remove();
    await flushMicrotasks();
    expect(document.querySelectorAll('.theme-select-trigger')).toHaveLength(1);
    expect(document.querySelectorAll('.theme-switch')).toHaveLength(2);

    disposables.clear();
    expect(document.querySelectorAll('.theme-switch')).toHaveLength(0);
    expect(document.querySelectorAll('.theme-select-trigger')).toHaveLength(0);
    expect(firstSwitch.classList.contains('theme-switch--enhanced')).toBe(false);
    expect(firstSwitch.style.getPropertyValue('anchor-name')).toBe('');
    expect(firstSwitch.parentElement!.style.position).toBe('');
    expect(firstSelect.classList.contains('theme-select-native')).toBe(false);
  });
});
