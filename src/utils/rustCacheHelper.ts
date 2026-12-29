/**
 * Rust 后端缓存辅助 — 闲置/紧急清理时释放 native 内存
 * IndexedDB 仍保留数据，下次读取会重新加载
 */

let tauriInvoke: typeof import('@tauri-apps/api/core').invoke | null = null;

async function getInvoke() {
    if (tauriInvoke) return tauriInvoke;
    try {
        const mod = await import('@tauri-apps/api/core');
        tauriInvoke = mod.invoke;
        return tauriInvoke;
    } catch {
        return null;
    }
}

export async function clearRustCache(): Promise<boolean> {
    try {
        const invoke = await getInvoke();
        if (!invoke) return false;
        await invoke('rust_cache_clear');
        return true;
    } catch {
        return false;
    }
}

export async function getRustCacheStats(): Promise<{
    entries: number;
    total_bytes: number;
    max_entries: number;
    max_bytes: number;
} | null> {
    try {
        const invoke = await getInvoke();
        if (!invoke) return null;
        return await invoke('rust_cache_stats');
    } catch {
        return null;
    }
}
