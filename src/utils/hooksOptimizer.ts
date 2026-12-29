/**
 * Hooks 优化器 - 延迟加载非关键 hooks
 * 用于减少初始内存占用
 */

/**
 * 延迟加载 hook
 */
export async function loadHook<T>(
    importFn: () => Promise<{ default: T }>
): Promise<T> {
    const module = await importFn();
    return module.default;
}

/**
 * 预加载 hooks（在空闲时）
 */
export function preloadHooks(
    importFns: Array<() => Promise<any>>
) {
    if (typeof requestIdleCallback !== 'undefined') {
        requestIdleCallback(() => {
            importFns.forEach(importFn => {
                importFn().catch(() => {
                    // 静默处理预加载失败
                });
            });
        });
    } else {
        // 降级方案：使用 setTimeout
        setTimeout(() => {
            importFns.forEach(importFn => {
                importFn().catch(() => {
                    // 静默处理预加载失败
                });
            });
        }, 2000);
    }
}

/**
 * 关键 hooks（立即加载）
 * 这些 hooks 在应用启动时必须立即可用
 */
export const CRITICAL_HOOKS = [
    'useApiConfig',
    'useLocalStorage',
    'useGeneration',
    'useStoryboard',
    'useCanvasEvents',
    'useChat',
    'useKeyboardShortcuts',
    'useModals',
    'useContextMenus',
    'useToast',
];

/**
 * 非关键 hooks（延迟加载）
 * 这些 hooks 可以在空闲时加载
 */
export const NON_CRITICAL_HOOKS = [
    'useApiTesting',
    'useAssetCache',
    'useLazyContent',
    'usePerformanceStats',
    'useVideoAnalysis',
    'useVideoFreezeManager',
    'useLightboxValidation',
    'useKlingCallbackConnection',
];
