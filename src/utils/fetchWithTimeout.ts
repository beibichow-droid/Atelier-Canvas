/**
 * 带超时的 fetch：任何请求挂起都会在 timeoutMs 后 Abort 并 reject，
 * 避免「生成节点永久 running / 并发位被卡死」的问题。
 * 兼容外部传入的 AbortSignal（如调用方自己的取消）。
 */
export function fetchWithTimeout(
  url: string,
  init: RequestInit = {},
  timeoutMs = 120000,
): Promise<Response> {
  const ctrl = new AbortController();
  const timer = globalThis.setTimeout(() => ctrl.abort(), timeoutMs);
  const externalSignal = init.signal;
  const onExternalAbort = () => ctrl.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      ctrl.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }
  return fetch(url, { ...init, signal: ctrl.signal }).finally(() => {
    globalThis.clearTimeout(timer);
    if (externalSignal) externalSignal.removeEventListener('abort', onExternalAbort);
  });
}

/** 给任意 Promise 加超时（用于无法注入 signal 的调用，如 Tauri invoke / 代理封装） */
export function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: number | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = globalThis.setTimeout(
      () => reject(new Error(`请求超时（${timeoutMs}ms）：${label}`)),
      timeoutMs,
    ) as unknown as number;
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer !== undefined) globalThis.clearTimeout(timer);
  });
}
