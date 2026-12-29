export interface CanvasAgentSnapshotPublisherRuntime {
    isInteracting: () => boolean;
    publish: () => void | Promise<unknown>;
    setTimer: (callback: () => void, delayMs: number) => number;
    clearTimer: (id: number) => void;
    requestIdle?: (callback: () => void, timeoutMs: number) => number;
    cancelIdle?: (id: number) => void;
    onError: (error: unknown) => void;
}

/** Coalesce requests without doing snapshot/hash/DOM work during gestures or release settling. */
export function createCanvasAgentSnapshotPublisher(runtime: CanvasAgentSnapshotPublisherRuntime) {
    let disposed = false;
    let timer: number | null = null;
    let idle: number | null = null;
    let generation = 0;
    const clearPending = () => {
        generation += 1;
        if (timer !== null) runtime.clearTimer(timer);
        if (idle !== null) runtime.cancelIdle?.(idle);
        timer = null;
        idle = null;
    };
    const flush = () => {
        if (disposed) return;
        clearPending();
        const token = generation;
        const current = () => !disposed && token === generation;
        const defer = () => {
            timer = runtime.setTimer(() => { if (current()) { timer = null; flush(); } }, 300);
        };
        if (runtime.isInteracting()) { defer(); return; }
        const publish = () => {
            if (!current()) return;
            idle = null;
            timer = null;
            if (runtime.isInteracting()) { defer(); return; }
            try { void Promise.resolve(runtime.publish()).catch(runtime.onError); }
            catch (error) { runtime.onError(error); }
        };
        if (runtime.requestIdle) idle = runtime.requestIdle(publish, 8000);
        else timer = runtime.setTimer(publish, 120);
    };
    return {
        flush,
        dispose() { disposed = true; clearPending(); },
    };
}
