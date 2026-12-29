import type { HistoryItem } from '../../types';

/** One pending snapshot per task, never an unbounded array of polling ticks. */
export function createHistoryRuntimeSyncQueue(ports: {
    defer(callback: () => void): void;
    sync(item: HistoryItem): void;
    report(error: unknown): void;
}) {
    const pending = new Map<string, HistoryItem>();
    let active = true, scheduled = false, epoch = 0;
    return {
        activate() { active = true; },
        enqueue(items: HistoryItem[]) {
            if (!active || !items.length) return;
            for (const item of items) pending.set(String(item.id), item);
            if (scheduled) return;
            scheduled = true;
            const request = epoch;
            ports.defer(() => {
                if (!active || request !== epoch) return;
                scheduled = false;
                const batch = [...pending.values()]; pending.clear();
                for (const item of batch) {
                    try { ports.sync(item); } catch (error) { ports.report(error); }
                }
            });
        },
        dispose() { active = false; epoch++; scheduled = false; pending.clear(); },
    };
}
