/**
 * 合批的本地路径存在性检查。
 *
 * 打开大项目、滚动历史列表时，画布会对几百个素材各发一次 plugin-fs `exists` IPC，
 * 在通道里排队，图片显示慢一拍。这里把同一轮事件循环里的检查收集起来，
 * 用一次 `manifest_db_paths_exist` 调用批量返回。
 *
 * 旧版 Rust 端没有该命令时，回退为逐个 `exists`，行为与原来一致。
 */
import { invoke } from '@tauri-apps/api/core';
import { exists } from '@tauri-apps/plugin-fs';

/** 单次 IPC 最多带多少条路径，避免一次请求体过大 */
const MAX_BATCH = 512;

type Waiter = { resolve: (value: boolean) => void; reject: (error: unknown) => void };

let pending = new Map<string, Waiter[]>();
let scheduled = false;
let batchCommandMissing = false;

async function existsOneByOne(paths: string[]): Promise<boolean[]> {
    return Promise.all(paths.map((path) => exists(path)));
}

async function checkChunk(paths: string[]): Promise<boolean[]> {
    if (!batchCommandMissing) {
        try {
            const result = await invoke<boolean[]>('manifest_db_paths_exist', { paths });
            if (Array.isArray(result) && result.length === paths.length) return result;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error ?? '');
            // 只有命令不存在 / 未授权才永久回退；其它错误本轮回退即可
            if (/not found|not allowed|unknown command/i.test(message)) batchCommandMissing = true;
        }
    }
    return existsOneByOne(paths);
}

async function flush(): Promise<void> {
    scheduled = false;
    const batch = pending;
    pending = new Map();
    const paths = [...batch.keys()];
    for (let i = 0; i < paths.length; i += MAX_BATCH) {
        const chunk = paths.slice(i, i + MAX_BATCH);
        try {
            const results = await checkChunk(chunk);
            chunk.forEach((path, index) => {
                for (const waiter of batch.get(path) ?? []) waiter.resolve(results[index] === true);
            });
        } catch (error) {
            for (const path of chunk) {
                for (const waiter of batch.get(path) ?? []) waiter.reject(error);
            }
        }
    }
}

/** 与 plugin-fs `exists(path)` 语义相同；同一轮事件循环内的调用合并成一次 IPC。 */
export function batchedPathExists(path: string): Promise<boolean> {
    return new Promise<boolean>((resolve, reject) => {
        const waiters = pending.get(path);
        if (waiters) waiters.push({ resolve, reject });
        else pending.set(path, [{ resolve, reject }]);
        if (!scheduled) {
            scheduled = true;
            // 微任务边界：合并同一 tick 内多个组件的检查，省掉 setTimeout(0) 宏任务延迟
            queueMicrotask(() => void flush());
        }
    });
}

/** 测试用：重置模块状态 */
export function resetBatchedPathExistsForTests(): void {
    pending = new Map();
    scheduled = false;
    batchCommandMissing = false;
}
