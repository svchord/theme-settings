import { afterEach, describe, expect, it, vi } from 'vitest';
import { cancelDomSync, DOM_SYNC_PRIORITY, scheduleDomSync } from '@/dom-sync';
import { flushMicrotasks, afterMacrotask } from './helpers/dom';

describe('dom-sync', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('同 key 合并取最新闭包与最小优先级（两个新闭包都早于优先级 15），旧闭包不执行且嵌套任务早于宏任务', async () => {
    const order: string[] = [];
    const keyA = {};
    const keyB = {};

    scheduleDomSync(keyA, 10, () => order.push('A-old'));
    scheduleDomSync(keyA, 20, () => {
      order.push('A-new');
      scheduleDomSync(keyA, 20, () => order.push('nested'));
    });
    scheduleDomSync(keyB, 20, () => order.push('B-old'));
    scheduleDomSync(keyB, 10, () => order.push('B-new'));
    scheduleDomSync({}, 15, () => order.push('mid-15'));
    setTimeout(() => order.push('macro'), 0);

    expect(order).toEqual([]);
    await flushMicrotasks();
    expect(order).toEqual(['A-new', 'B-new', 'mid-15', 'nested']);

    await afterMacrotask();
    expect(order).toEqual(['A-new', 'B-new', 'mid-15', 'nested', 'macro']);
  });

  it('不同 key 按 priority 升序执行，与调度先后顺序无关', async () => {
    const order: string[] = [];
    const keys = [{}, {}, {}, {}];
    scheduleDomSync(keys[0]!, 30, () => order.push('p30'));
    scheduleDomSync(keys[1]!, 20, () => order.push('p20-a'));
    scheduleDomSync(keys[2]!, 10, () => order.push('p10'));
    scheduleDomSync(keys[3]!, 20, () => order.push('p20-b'));

    await flushMicrotasks();
    expect(order).toEqual(['p10', 'p20-a', 'p20-b', 'p30']);
  });

  it('cancelDomSync 取消待执行任务，不存在时无操作', async () => {
    const run = vi.fn();
    const other = vi.fn();
    const key = {};
    scheduleDomSync(key, DOM_SYNC_PRIORITY.ENHANCE, run);
    scheduleDomSync({}, DOM_SYNC_PRIORITY.ENHANCE, other);
    cancelDomSync(key);
    cancelDomSync({});

    await flushMicrotasks();
    expect(run).not.toHaveBeenCalled();
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('一个任务抛错被重抛到 microtask，不阻塞同批其他任务', async () => {
    const errors: unknown[] = [];
    const realQueueMicrotask = globalThis.queueMicrotask;
    vi.stubGlobal('queueMicrotask', (fn: () => void) => {
      realQueueMicrotask(() => {
        try {
          fn();
        } catch (error) {
          errors.push(error);
        }
      });
    });

    const order: string[] = [];
    const failure = new Error('sync failed');
    scheduleDomSync({}, DOM_SYNC_PRIORITY.ENHANCE, () => {
      order.push('throw');
      throw failure;
    });
    scheduleDomSync({}, DOM_SYNC_PRIORITY.ENHANCE, () => order.push('after'));

    await flushMicrotasks();

    expect(order).toEqual(['throw', 'after']);
    expect(errors).toEqual([failure]);
  });
});
