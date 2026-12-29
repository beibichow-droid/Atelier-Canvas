import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
import { createHistoryDeletionController, type HistoryDeletionPorts } from '../history/historyDeletionController';
import { createHistoryPersistenceController } from '../history/historyPersistenceController';

const item = (id: string, extra: Partial<HistoryItem> = {}) => ({ id, type: 'image', status: 'completed', prompt: id, ...extra } as HistoryItem);
const drain = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
function setup() {
    const callbacks: Array<() => void> = [];
    const ports: HistoryDeletionPorts = { defer: fn => callbacks.push(fn), schedule: (fn, delay) => Number(setTimeout(fn, delay)),
        cancel: timer => clearTimeout(timer), markIds: vi.fn(), markUrls: vi.fn(), persistLatest: vi.fn(async () => {}), report: vi.fn() };
    return { callbacks, ports, controller: createHistoryDeletionController(ports) };
}

describe('history deletion scheduling', () => {
    beforeEach(() => vi.useFakeTimers()); afterEach(() => vi.useRealTimers());
    it('coalesces repeated deletions and marks IDs and URLs outside the command call stack', async () => {
        const s = setup(); s.controller.enqueue([item('a')]); s.controller.enqueue([item('a'), item('b')]);
        expect(s.ports.markIds).not.toHaveBeenCalled(); expect(s.callbacks).toHaveLength(1); s.callbacks[0]();
        expect(s.ports.markIds).toHaveBeenCalledExactlyOnceWith(['a', 'b']); expect(s.ports.markUrls).toHaveBeenCalledExactlyOnceWith([item('a'), item('b')]);
        await vi.advanceTimersByTimeAsync(700); expect(s.ports.persistLatest).toHaveBeenCalledOnce(); expect(s.ports.markIds).toHaveBeenCalledOnce();
    });
    it('continuous deletion resets only the save timer, never drops earlier tombstones', async () => {
        const s = setup(); s.controller.enqueue([item('a')]); s.callbacks[0](); await vi.advanceTimersByTimeAsync(600);
        s.controller.enqueue([item('b')]); s.callbacks[1](); await vi.advanceTimersByTimeAsync(699);
        expect(s.ports.persistLatest).not.toHaveBeenCalled(); await vi.advanceTimersByTimeAsync(1);
        expect(vi.mocked(s.ports.markIds).mock.calls.flat(2)).toEqual(['a', 'b']); expect(s.ports.persistLatest).toHaveBeenCalledOnce();
    });
    it('retries a failed tombstone batch at delayed flush without an unhandled rejection', async () => {
        const s = setup(); vi.mocked(s.ports.markUrls).mockImplementationOnce(() => { throw new Error('marker failure'); });
        s.controller.enqueue([item('a')]); s.callbacks[0](); expect(s.ports.report).toHaveBeenCalledOnce();
        await vi.advanceTimersByTimeAsync(700); expect(s.ports.markUrls).toHaveBeenCalledTimes(2); expect(s.ports.persistLatest).toHaveBeenCalledOnce();
    });
    it('keeps a failed save dirty for the next explicit flush', async () => {
        const s = setup(); vi.mocked(s.ports.persistLatest).mockRejectedValueOnce(new Error('storage failure'));
        s.controller.enqueue([item('a')]); await s.controller.flush(); await s.controller.flush();
        expect(s.ports.report).toHaveBeenCalledOnce(); expect(s.ports.persistLatest).toHaveBeenCalledTimes(2);
    });
    it('flushes markers before exit and avoids duplicate pagehide/beforeunload work', async () => {
        const s = setup(); s.controller.enqueue([item('a')]); const exit = s.controller.flush();
        expect(s.ports.markIds).toHaveBeenCalledWith(['a']); await exit; await s.controller.flush(); await vi.runAllTimersAsync();
        expect(s.ports.persistLatest).toHaveBeenCalledOnce();
    });
    it('flushes pending deletion on unmount and invalidates old microtasks after activation', async () => {
        const s = setup(); s.controller.enqueue([item('a')]); s.controller.dispose();
        expect(s.ports.markIds).toHaveBeenCalledWith(['a']); s.controller.activate(); s.controller.enqueue([item('b')]);
        s.callbacks[0](); expect(s.ports.markIds).toHaveBeenCalledOnce(); s.callbacks[1]();
        expect(s.ports.markIds).toHaveBeenLastCalledWith(['b']); await vi.runAllTimersAsync(); expect(s.ports.persistLatest).toHaveBeenCalledTimes(2);
    });
    it('does nothing for empty input or a disposed controller', async () => {
        const s = setup(); s.controller.enqueue([]); s.controller.dispose(); s.controller.enqueue([item('a')]);
        await vi.runAllTimersAsync(); expect(s.callbacks).toHaveLength(0); expect(s.ports.persistLatest).not.toHaveBeenCalled();
    });
    it('uses the latest history when saving, including a callback received after deletion', async () => {
        const s = setup(); let latest = [item('keep')]; const saved: HistoryItem[][] = [];
        s.ports.persistLatest = async () => { saved.push(latest); };
        s.controller.enqueue([item('deleted')]); s.callbacks[0](); latest = [item('new-result'), ...latest];
        await vi.advanceTimersByTimeAsync(700); expect(saved[0]).toBe(latest); expect(saved[0][0].id).toBe('new-result');
    });
    it('shares write ordering with generation persistence instead of racing a second idle writer', async () => {
        const s = setup(), marked = new Set<string>(), writes: HistoryItem[][] = []; let release!: () => void;
        const persistence = createHistoryPersistenceController({ delay: 600, interacting: () => false,
            schedule: (fn, delay) => Number(setTimeout(fn, delay)), cancel: timer => clearTimeout(timer), migrate: async () => true,
            filter: items => items.filter(h => !marked.has(h.id)), report: s.ports.report,
            persist: async items => { writes.push(items); if (writes.length === 1) await new Promise<void>(resolve => { release = resolve; }); },
        });
        let latest = [item('old'), item('live', { status: 'generating' })]; const first = persistence.flush(latest, true); await drain();
        s.ports.markIds = ids => { for (const id of ids) marked.add(id); };
        s.ports.persistLatest = () => persistence.flush(latest, true);
        s.controller.enqueue([latest[0]]); latest = [item('live')]; s.callbacks[0]();
        persistence.observe([item('live', { status: 'generating' })], latest, true);
        await vi.advanceTimersByTimeAsync(700); expect(writes).toHaveLength(1);
        release(); await first; await drain(); expect(writes[1]).toEqual([item('live')]); expect(writes).toHaveLength(2);
    });
    it('persists an empty window when deleting the last item (fallback cleanup still runs)', async () => {
        const persist = vi.fn(async () => {}), s = setup();
        const writer = createHistoryPersistenceController({ delay: 600, interacting: () => false,
            schedule: (fn, delay) => Number(setTimeout(fn, delay)), cancel: timer => clearTimeout(timer),
            migrate: async () => true, filter: items => items, persist, report: s.ports.report });
        s.ports.persistLatest = () => writer.flush([], true); s.controller.enqueue([item('last')]); await s.controller.flush();
        expect(persist).toHaveBeenCalledExactlyOnceWith([]);
    });
});
