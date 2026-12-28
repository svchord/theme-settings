/** 有限次微任务让 MutationObserver 批次与嵌套 microtask 收敛；绝不跨到宏任务或 rAF。 */
export async function flushMicrotasks(rounds = 8): Promise<void> {
  for (let i = 0; i < rounds; i++) await Promise.resolve();
}

/** 先让微任务批次收敛，再等一次 rAF（供依赖帧末合批的功能断言使用）。 */
export async function nextFrame(): Promise<void> {
  await Promise.resolve();
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}

/** 仅当被测功能本身用 setTimeout(0) 宏任务调度时调用（如 slider 的同步定时器）。 */
export async function afterMacrotask(): Promise<void> {
  await Promise.resolve();
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
}
