import type { HistoryItem } from '../../types';

export interface HistoryDeletionPorts {
    defer(callback: () => void): void;
    schedule(callback: () => void, delay: number): number;
    cancel(timer: number): void;
    markIds(ids: string[]): void;
    markUrls(items: HistoryItem[]): void;
    /** Must read the latest window when called, and use the normal ordered writer. */
    persistLatest(): Promise<void>;
    report(error: unknown): void;
}

/** Tombstones are immediate microtask work; saving is debounced in the shared writer. */
export function createHistoryDeletionController(ports: HistoryDeletionPorts) {
    const pending = new Map<string, HistoryItem>();
    let active = true, dirty = false, scheduled = false, epoch = 0, timer: number | null = null;
    const cancelTimer = () => { if (timer !== null) ports.cancel(timer); timer = null; };
    const markPending = () => {
        if (!pending.size) return;
        try {
            const items = [...pending.values()];
            ports.markIds(items.map(item => String(item.id)));
            ports.markUrls(items);
            pending.clear();
        } catch (error) {
            // Keep the batch for the delayed flush (or the next explicit flush) to retry.
            ports.report(error);
        }
    };
    const flush = async () => {
        cancelTimer();
        if (!dirty) return;
        markPending();
        dirty = pending.size > 0;
        try { await ports.persistLatest(); }
        catch (error) { dirty = true; ports.report(error); }
    };
    return {
        activate() { active = true; },
        enqueue(items: HistoryItem[]) {
            if (!active || !items.length) return;
            for (const item of items) pending.set(String(item.id), item);
            dirty = true;
            if (!scheduled) {
                scheduled = true;
                const request = epoch;
                ports.defer(() => {
                    if (!active || request !== epoch) return;
                    scheduled = false; markPending();
                });
            }
            cancelTimer();
            timer = ports.schedule(() => { void flush(); }, 700);
        },
        flush,
        dispose() {
            // Flush markers synchronously before cancelling callbacks; I/O may finish after unmount.
            void flush(); active = false; epoch++; scheduled = false; cancelTimer();
        },
    };
}
