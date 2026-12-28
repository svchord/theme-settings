/** 在回调执行期间捕获原生异步回调抛到 window 的 error（preventDefault），结束后必定移除监听。 */
export async function captureWindowErrors(run: () => void | Promise<void>): Promise<unknown[]> {
  const errors: unknown[] = [];
  const onError = (event: ErrorEvent) => {
    event.preventDefault();
    errors.push(event.error);
  };
  window.addEventListener('error', onError);
  try {
    await run();
  } finally {
    window.removeEventListener('error', onError);
  }
  return errors;
}
