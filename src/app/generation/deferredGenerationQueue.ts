import type { GenerationDocumentSession } from './generationDocumentSession';

/** Reject work that has not started; already submitted model work is not replayed or cancelled. */
export function createDeferredGenerationQueue<Api>(document: GenerationDocumentSession, ensureMount: () => void) {
    let api: Api | null = null;
    const pending = new Set<{ start(api: Api): void; reject(error: Error): void; current(): boolean }>();
    const cancelStale = () => {
        api = null; // The previous runner API still closes over the previous document's inputs.
        for (const item of pending) if (!item.current()) {
            pending.delete(item); item.reject(new Error('画布项目已切换，已取消尚未派发的生成请求。'));
        }
    };
    return {
        run<T>(execute: (api: Api) => T): T | Promise<Awaited<T>> {
            const lease = document.lease();
            lease.assertCurrent();
            ensureMount();
            lease.assertCurrent();
            if (api) return execute(api);
            return new Promise<Awaited<T>>((resolve, reject) => {
                const item = { reject, current: lease.isCurrent, start(readyApi: Api) {
                    try { lease.assertCurrent(); Promise.resolve(execute(readyApi)).then(resolve, reject); }
                    catch (error) { reject(error); }
                } };
                pending.add(item);
            });
        },
        ready(next: Api) {
            api = next;
            const batch = [...pending]; pending.clear();
            for (const item of batch) item.start(next);
        },
        cancelStale,
        dispose() {
            api = null;
            for (const item of pending) item.reject(new Error('生成入口已卸载，请重新打开画布后重试。'));
            pending.clear();
        },
    };
}
