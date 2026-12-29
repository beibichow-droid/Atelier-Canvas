import type { HistoryItem } from '../../types';
import { planHistoryPersistence } from './historyPersistencePlan';

export interface HistoryPersistenceRuntime {
    delay: number;
    interacting(): boolean;
    schedule(callback: () => void, delay: number): number;
    cancel(timer: number): void;
    migrate(): Promise<unknown>;
    filter(items: HistoryItem[]): HistoryItem[];
    persist(items: HistoryItem[]): Promise<void>;
    report(error: unknown): void;
}

/** Application-level scheduling, not another history store. Existing SQLite/fallback policies remain authoritative. */
export function createHistoryPersistenceController(runtime: HistoryPersistenceRuntime) {
    let active = true, timer: number | null = null, delayed: HistoryItem[] | null = null;
    let worker: Promise<void> | null = null;
    let pendingWrite = false;
    const pending = new Map<string, HistoryItem>();
    const cancelTimer = () => {
        if (timer !== null) runtime.cancel(timer);
        timer = null;
    };
    const enqueue = (items: HistoryItem[]): Promise<void> => {
        pendingWrite = true;
        for (const item of items) pending.set(String(item.id), item);
        if (worker) return worker;
        worker = (async () => {
            while (pendingWrite) {
                pendingWrite = false;
                const batch = [...pending.values()];
                pending.clear();
                try {
                    await runtime.migrate();
                    await runtime.persist(runtime.filter(batch));
                } catch (error) {
                    // Preserve the old quota retry, including the disk-mirror fallback in persistence.
                    if (error instanceof DOMException && (error.name === 'QuotaExceededError' || error.code === 22)) {
                        try { await runtime.persist(runtime.filter(batch)); }
                        catch (retryError) { runtime.report(retryError); }
                    } else runtime.report(error);
                }
            }
        })().finally(() => {
            worker = null;
            if (pendingWrite) return enqueue([]);
        });
        return worker;
    };
    const releaseDelayed = () => {
        timer = null;
        if (!active || !delayed) return;
        if (runtime.interacting()) {
            timer = runtime.schedule(releaseDelayed, runtime.delay);
            return;
        }
        const batch = delayed;
        delayed = null;
        void enqueue(batch);
    };
    return {
        activate() { active = true; },
        observe(previous: HistoryItem[], next: HistoryItem[], hydrated: boolean) {
            if (!active || !hydrated) return;
            const plan = planHistoryPersistence(previous, next);
            if (!plan.changed) return;
            // Replace a pending generating snapshot before releasing a terminal batch.
            delayed = next;
            cancelTimer();
            timer = runtime.schedule(releaseDelayed, runtime.delay);
            if (plan.terminal.length) void enqueue(plan.terminal);
        },
        flush(items: HistoryItem[], hydrated: boolean) {
            if (!active || !hydrated) return Promise.resolve();
            cancelTimer();
            delayed = null;
            return enqueue(items);
        },
        dispose() {
            active = false;
            cancelTimer();
            delayed = null;
            // Already submitted global-history writes finish; there are no React callbacks in this worker.
        },
    };
}
