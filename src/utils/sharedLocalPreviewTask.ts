export type SharedLocalPreviewTask<T> = {
    promise: Promise<T>;
    controller: AbortController;
    consumers: number;
    settled: boolean;
    /** 当前排队/执行优先级；后来的高优调用方可 bump */
    priority: number;
    bumpPriority?: (priority: number) => void;
};

export type ShareLocalPreviewTaskOptions = {
    signal?: AbortSignal;
    /** 越大越优先；默认 0。后来的更高 priority 会尝试 bump 底层队列。 */
    priority?: number;
};

/** One node leaving must not cancel a preview still used by another node or a background save. */
export function shareLocalPreviewTask<T>(
    tasks: Map<string, SharedLocalPreviewTask<T>>,
    key: string,
    operation: (signal: AbortSignal) => Promise<T>,
    signalOrOptions?: AbortSignal | ShareLocalPreviewTaskOptions,
    /** @deprecated 兼容旧四参：bump 回调；优先用 options + task.bumpPriority */
    onCreated?: (task: SharedLocalPreviewTask<T>) => void,
): Promise<T> {
    const options: ShareLocalPreviewTaskOptions =
        signalOrOptions && typeof signalOrOptions === 'object' && !('aborted' in signalOrOptions)
            ? (signalOrOptions as ShareLocalPreviewTaskOptions)
            : { signal: signalOrOptions as AbortSignal | undefined };
    const signal = options.signal;
    const priority = Number.isFinite(options.priority) ? Number(options.priority) : 0;

    if (signal?.aborted) return Promise.reject(signal.reason);
    let task = tasks.get(key);
    if (!task) {
        const controller = new AbortController();
        const created: SharedLocalPreviewTask<T> = {
            controller,
            consumers: 0,
            settled: false,
            priority,
            promise: Promise.resolve().then(() => {
                controller.signal.throwIfAborted();
                return operation(controller.signal);
            }),
        };
        created.promise = created.promise.finally(() => {
            created.settled = true;
            if (tasks.get(key) === created) tasks.delete(key);
        });
        tasks.set(key, created);
        task = created;
        onCreated?.(created);
    } else if (priority > task.priority) {
        task.priority = priority;
        task.bumpPriority?.(priority);
    }
    const shared = task;
    shared.consumers += 1;
    return new Promise<T>((resolve, reject) => {
        let released = false;
        const release = () => {
            if (released) return;
            released = true;
            signal?.removeEventListener('abort', abort);
            shared.consumers -= 1;
            if (shared.consumers === 0 && !shared.settled) {
                // Remove immediately so a later remount can retry, rather than join an aborted task.
                if (tasks.get(key) === shared) tasks.delete(key);
                shared.controller.abort();
            }
        };
        const abort = () => { release(); reject(signal?.reason); };
        signal?.addEventListener('abort', abort, { once: true });
        shared.promise.then(
            (value) => { release(); resolve(value); },
            (error) => { release(); reject(error); },
        );
    });
}
