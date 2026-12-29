import type { HistoryItem } from '../../types';
import type { HistoryStorageMode, HistoryDbPageResult } from '../../utils/historySqlite';
import { mergeHistoryPage, reconcileLoadedHistory } from './historyLoadMerge';
import { sortHistoryItemsNewestFirst } from '../../utils/historySort';

export interface HistoryLoadPorts {
    mode(): HistoryStorageMode;
    open(): boolean;
    hydrated: { current: boolean };
    read(): HistoryItem[];
    cold(mode: HistoryStorageMode, startup: boolean): Promise<HistoryDbPageResult>;
    page(mode: HistoryStorageMode, offset: number, limit: number): Promise<HistoryDbPageResult>;
    pack(items: HistoryItem[]): HistoryItem[];
    heal(items: HistoryItem[], current: () => boolean): HistoryItem[];
    commit(update: (previous: HistoryItem[]) => HistoryItem[], current: () => boolean): void;
    repaired(items: HistoryItem[], current: () => boolean): void;
    hasMore(value: boolean): void;
    yieldMain(): Promise<void>;
    idle(): Promise<void>;
    error(error: unknown): void;
}

/** Owns loading only. History is global; ownership follows storage mode/panel requests, not project ID. */
export function createHistoryLoadController(p: HistoryLoadPorts) {
    let epoch = 0, active = false, busy = false, full = false, offset = 0, hasMore = false;
    const invalidate = () => { epoch++; busy = false; full = false; offset = 0; hasMore = false; p.hasMore(false); };
    const lease = () => {
        const own = epoch, mode = p.mode();
        return { mode, current: () => active && own === epoch && p.mode() === mode };
    };
    const more = (value: boolean) => { hasMore = value; p.hasMore(value); };
    const loadFull = async () => {
        if (!active || !p.open() || !p.hydrated.current || busy || full) return;
        const job = lease(), current = () => job.current() && p.open();
        busy = true;
        const baseline = new Map(p.read().map(h => [String(h.id), h]));
        try {
            await p.yieldMain(); if (!current()) return;
            const byId = new Map<string, HistoryItem>();
            let nextOffset = 0, remaining = false;
            for (let index = 0; index < 100; index++) {
                await p.idle(); if (!current()) return;
                const page = await p.page(job.mode, nextOffset, 200);
                if (!current()) return;
                // A gesture may have started while the disk/IPC read was pending.
                await p.idle(); if (!current()) return;
                const fresh: HistoryItem[] = [];
                for (const item of page.items) {
                    const id = String(item.id || '').trim();
                    if (!id || byId.has(id)) continue;
                    byId.set(id, item); fresh.push(item);
                }
                if (fresh.length) p.commit(previous => mergeHistoryPage(previous, fresh, false, baseline), current);
                // Advance the SQL cursor, not the post-filter/dedup item count.
                nextOffset = page.offset + page.limit;
                remaining = page.hasMore;
                if (!remaining || page.items.length === 0) break;
                await p.yieldMain(); if (!current()) return;
            }
            if (!current()) return;
            if (byId.size) {
                await p.idle(); if (!current()) return;
                const healed = p.heal([...byId.values()], current);
                await p.yieldMain(); if (!current()) return;
                await p.idle(); if (!current()) return;
                p.commit(previous => {
                    const result = reconcileLoadedHistory(previous, healed, baseline);
                    if (result.repairedMjFromMemory) p.repaired(result.items, current);
                    return result.items;
                }, current);
            }
            offset = nextOffset; more(remaining); full = true;
        } catch (error) { if (current()) p.error(error); }
        finally { if (job.current()) busy = false; }
    };
    const loadCold = async (startup: boolean) => {
        const job = lease(); busy = true;
        try {
            const page = await p.cold(job.mode, startup);
            if (!job.current()) return;
            await p.idle(); if (!job.current()) return;
            // Startup may race a newly completed task; retain current in-memory entries.
            p.commit(previous => {
                const entries = new Map(page.items.map(h => [String(h.id), h]));
                for (const item of previous) if (startup || item.status === 'generating') entries.set(String(item.id), item);
                const incoming = sortHistoryItemsNewestFirst([...entries.values()]);
                return p.open() ? incoming : p.pack(incoming);
            }, job.current);
            p.hydrated.current = true; offset = page.offset + page.limit; more(page.hasMore);
        } catch (error) { if (job.current()) p.error(error); }
        finally {
            if (job.current()) { busy = false; if (p.open() && p.hydrated.current) void loadFull(); }
        }
    };
    return {
        start() { active = true; invalidate(); return loadCold(!p.hydrated.current); },
        async modeChanged() { if (!active) return; invalidate(); return loadCold(!p.hydrated.current); },
        openChanged() {
            if (!p.hydrated.current) return;
            invalidate();
            if (p.open()) void loadFull();
            else { const job = lease(); p.commit(previous => p.pack(previous), job.current); }
        },
        async loadMore() {
            if (!active || !p.open() || !p.hydrated.current || !hasMore || busy) return;
            const job = lease(), current = () => job.current() && p.open(); busy = true;
            try {
                await p.idle(); if (!current()) return;
                const page = await p.page(job.mode, offset, 200);
                if (!current()) return;
                await p.idle(); if (!current()) return;
                p.commit(previous => mergeHistoryPage(previous, page.items, true), current);
                offset = page.offset + page.limit; more(page.hasMore);
            } catch (error) { if (current()) p.error(error); }
            finally { if (job.current()) busy = false; }
        },
        dispose() { active = false; epoch++; busy = false; },
    };
}
