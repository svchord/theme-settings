export const DOM_SYNC_PRIORITY = { CLEANUP: 10, ENHANCE: 20 } as const;

interface SyncTask {
  priority: number;
  run: () => void;
}

const pending = new Map<object, SyncTask>();
let scheduled = false;

function flush(): void {
  scheduled = false;
  const batch = [...pending.values()];
  pending.clear();
  batch.sort((a, b) => a.priority - b.priority);
  for (const task of batch) {
    try {
      task.run();
    } catch (error) {
      queueMicrotask(() => {
        throw error;
      });
    }
  }
}

/** 同一绘制帧前的多次调度合并到同一 microtask，保证原生控件不会被先画成未增强样式。 */
export function scheduleDomSync(key: object, priority: number, run: () => void): void {
  const existing = pending.get(key);
  if (existing) {
    existing.run = run;
    existing.priority = Math.min(existing.priority, priority);
  } else {
    pending.set(key, { priority, run });
  }
  if (!scheduled) {
    scheduled = true;
    queueMicrotask(flush);
  }
}

export function cancelDomSync(key: object): void {
  pending.delete(key);
}
