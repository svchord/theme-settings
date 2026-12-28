import { vi } from 'vitest';

export interface NativeObserverTracker {
  /** 当前仍持有有效观察目标的原生实例（super.observe 成功才计入，disconnect 移除） */
  active: Set<MutationObserver>;
  /** 每个实例当前观察的 target 节点集合（弱引用键，断开即 delete，不持有已释放实例） */
  targets: WeakMap<MutationObserver, Set<Node>>;
  created(): number;
}

/** 用原生包装器统计成功激活的原生观察器实例与 target；调用方文件用 afterEach 的 vi.unstubAllGlobals() 恢复。 */
export function trackNativeObservers(): NativeObserverTracker {
  const Native = MutationObserver;
  const active = new Set<MutationObserver>();
  const targets = new WeakMap<MutationObserver, Set<Node>>();
  let created = 0;

  class TrackingObserver extends Native {
    constructor(callback: MutationCallback) {
      super(callback);
      created += 1;
    }
    override observe(target: Node, init?: MutationObserverInit): void {
      super.observe(target, init);
      active.add(this);
      let set = targets.get(this);
      if (!set) {
        set = new Set();
        targets.set(this, set);
      }
      set.add(target);
    }
    override disconnect(): void {
      super.disconnect();
      active.delete(this);
      targets.delete(this);
    }
  }

  vi.stubGlobal('MutationObserver', TrackingObserver);
  return {
    active,
    targets,
    created: () => created,
  };
}
