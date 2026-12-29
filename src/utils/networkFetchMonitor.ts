/**
 * 判断 fetch 是否应计入「网络繁忙」监控（连接线/节点渲染优化器共用）。
 * Tauri IPC、blob: 等不计入，避免误触发性能预设切换与整树重渲染。
 */
export function shouldCountFetchForNetworkMonitor(url: string): boolean {
    if (!url) return true;
    if (url.startsWith('blob:') || url.startsWith('data:')) return false;
    const lower = url.toLowerCase();
    if (lower.includes('plugin:') || lower.includes('plugin%3a')) return false;
    if (lower.includes('ipc.localhost')) return false;
    if (lower.includes('asset.localhost') || lower.includes('tauri.localhost')) return false;
    if (lower.includes('tauri://')) return false;
    if (lower.includes('127.0.0.1:47328') || lower.includes('localhost:47328')) return false;
    if (lower.includes('127.0.0.1:9527') || lower.includes('localhost:9527')) return false;
    if (lower.includes('127.0.0.1:9528') || lower.includes('localhost:9528')) return false;
    return true;
}

export function isTauriRuntime(): boolean {
    return (
        typeof window !== 'undefined' &&
        (!!(window as unknown as { __TAURI__?: unknown }).__TAURI__ ||
            !!(window as unknown as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__)
    );
}
