import { createElement, lazy, type ComponentType, type ComponentProps } from 'react';

const CHUNK_LOAD_ERROR_RE =
    /Failed to fetch dynamically imported module|Importing a module script failed|error loading dynamically imported module|Loading chunk [\d]+ failed/i;

export function isChunkLoadError(err: unknown): boolean {
    const msg = err instanceof Error ? err.message : String(err ?? '');
    return CHUNK_LOAD_ERROR_RE.test(msg);
}

type LazyFactory<T extends ComponentType<any>> = () => Promise<{ default: T }>;
const failedImports = new Set<() => void>();
export function resetFailedLazyImports(): void {
    for (const reset of failedImports) reset();
    failedImports.clear();
}

/**
 * Dev/HMR 或 Vite 重启后，旧页面可能仍引用失效 chunk；短暂重试可恢复，
 * 避免 Lazy 面板（如 BatchManageModal）一次 fetch 失败就触发全局 ErrorBoundary。
 */
export function lazyWithRetry<T extends ComponentType<any>>(
    factory: LazyFactory<T>,
    options?: { retries?: number; retryDelayMs?: number },
): ComponentType<ComponentProps<T>> & { preload: () => Promise<void> } {
    const retries = options?.retries ?? 2;
    const retryDelayMs = options?.retryDelayMs ?? 400;

    const createLazy = () => lazy(async () => {
        let lastError: unknown;
        for (let attempt = 0; attempt <= retries; attempt++) {
            try {
                return await factory();
            } catch (err) {
                lastError = err;
                if (!isChunkLoadError(err) || attempt >= retries) {
                    // React.lazy 会缓存 rejected Promise；下一次边界重挂载需使用新实例。
                    failedImports.add(reset);
                    throw err;
                }
                await new Promise((resolve) => setTimeout(resolve, retryDelayMs * (attempt + 1)));
            }
        }
        throw lastError;
    });
    let current = createLazy();
    const reset = () => { current = createLazy(); };
    // preload() 完成后直接渲染真实组件，跳过 lazy 首次挂起和 Suspense 骨架
    let resolved: T | null = null;
    const RetryableLazy = function RetryableLazy(props: ComponentProps<T>) {
        return createElement(resolved ?? current, props);
    } as ComponentType<ComponentProps<T>> & { preload: () => Promise<void> };
    RetryableLazy.preload = () => factory().then((m) => { resolved = m.default; });
    return RetryableLazy;
}
