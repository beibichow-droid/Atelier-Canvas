import type { HistoryItem } from '../../types';
import { planHistoryWrite, type HistoryUpdater, type HistoryWriteOrigin, type HistoryWritePolicy } from './historyWritePlan';

export interface HistoryWritePorts extends HistoryWritePolicy {
    current: { current: HistoryItem[] };
    publish(items: HistoryItem[]): void;
    sync(items: HistoryItem[]): void;
    deleted(items: HistoryItem[]): void;
    duplicate(id: string): void;
}

/**
 * Commands resolve against the latest accepted window, not a render-time state updater.
 * React receives a snapshot only when document history changes. Polling remains runtime-only.
 * The ref and the React snapshot share the same array; this is not a second full-history store.
 */
export function createHistoryWriteController(ports: HistoryWritePorts) {
    let active = true;
    return {
        activate() { active = true; },
        write(updater: HistoryUpdater, origin: HistoryWriteOrigin = 'update') {
            if (!active) return;
            const previous = ports.current.current;
            const raw = typeof updater === 'function' ? updater(previous) : updater;
            const plan = planHistoryWrite(previous, raw, origin, ports);
            if (plan.next !== previous) {
                ports.current.current = plan.next;
                ports.publish(plan.next);
            }
            ports.sync(plan.runtime);
            ports.deleted(plan.removed);
            for (const id of plan.duplicates) ports.duplicate(id);
        },
        dispose() { active = false; },
    };
}
