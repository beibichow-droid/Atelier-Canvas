import { describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
import { createHistoryLoadController, type HistoryLoadPorts } from '../history/historyLoadController';
import { mergeHistoryPage, reconcileLoadedHistory } from '../history/historyLoadMerge';

const item = (id: string, extra: Partial<HistoryItem> = {}) => ({ id, type: 'image', status: 'completed', prompt: id, timestamp: '2026-09-05', ...extra } as HistoryItem);
const page = (items: HistoryItem[], offset = 0, hasMore = false, limit = 200) => ({ items, offset, limit, hasMore, total: items.length });
const deferred = <T,>() => { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; };
const drain = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
function setup() {
    const state = { mode: 'local' as 'local' | 'oss', open: false, history: [] as HistoryItem[], more: false };
    const ports: HistoryLoadPorts = { mode: () => state.mode, open: () => state.open, hydrated: { current: false }, read: () => state.history,
        cold: vi.fn(async mode => page([item(mode)])), page: vi.fn(async mode => page([item(mode)])),
        pack: vi.fn(items => items), heal: vi.fn(items => items),
        commit: vi.fn((update, current) => { if (current()) state.history = update(state.history); }),
        repaired: vi.fn(), hasMore: vi.fn(value => { state.more = value; }), yieldMain: vi.fn(async () => {}), idle: vi.fn(async () => {}), error: vi.fn() };
    const controller = createHistoryLoadController(ports);
    return { state, ports, controller };
}

describe('history loading lifecycle', () => {
    it('loads one cold page and only marks hydration ready after reading succeeds', async () => {
        const s = setup(), pending = deferred<ReturnType<typeof page>>(); vi.mocked(s.ports.cold).mockReturnValue(pending.promise);
        const job = s.controller.start(); expect(s.ports.hydrated.current).toBe(false); expect(s.ports.commit).not.toHaveBeenCalled();
        pending.resolve(page([item('cold')])); await job;
        expect(s.ports.hydrated.current).toBe(true); expect(s.state.history[0].id).toBe('cold'); expect(s.ports.page).not.toHaveBeenCalled();
    });
    it('hydrates an already-open panel after cold startup completes', async () => {
        const s = setup(); s.state.open = true; await s.controller.start(); await drain();
        expect(s.ports.page).toHaveBeenCalledWith('local', 0, 200); expect(s.ports.heal).toHaveBeenCalledOnce();
    });
    it('keeps cold hydration pending until a gesture ends', async () => {
        const s = setup(), pending = deferred<ReturnType<typeof page>>(), idle = deferred<void>();
        vi.mocked(s.ports.cold).mockReturnValue(pending.promise);
        const job = s.controller.start();
        vi.mocked(s.ports.idle).mockReturnValue(idle.promise);
        pending.resolve(page([item('cold')])); await drain();
        expect(s.ports.commit).not.toHaveBeenCalled(); expect(s.ports.hydrated.current).toBe(false);
        idle.resolve(); await job;
        expect(s.state.history[0].id).toBe('cold'); expect(s.ports.hydrated.current).toBe(true);
    });
    it('does not lose a task that completes while startup is reading', async () => {
        const s = setup(), pending = deferred<ReturnType<typeof page>>(); vi.mocked(s.ports.cold).mockReturnValue(pending.promise);
        const job = s.controller.start(); const live = item('live'); s.state.history = [live]; pending.resolve(page([item('disk')])); await job;
        expect(s.state.history).toContain(live); expect(s.state.history.map(h => h.id)).toContain('disk');
    });
    it('a local page finishing after an OSS switch cannot mix modes', async () => {
        const s = setup(); await s.controller.start(); const old = deferred<ReturnType<typeof page>>();
        vi.mocked(s.ports.page).mockImplementation(async mode => mode === 'local' ? old.promise : page([item('oss-full')]));
        s.state.open = true; s.controller.openChanged(); await drain();
        s.state.mode = 'oss'; await s.controller.modeChanged(); await drain();
        old.resolve(page([item('late-local')])); await drain();
        expect(s.state.history.map(h => h.id)).toEqual(['oss-full']); expect(s.ports.error).not.toHaveBeenCalled();
    });
    it('a closed-panel cold reload also rejects an older mode response', async () => {
        const s = setup(); await s.controller.start(); const old = deferred<ReturnType<typeof page>>();
        vi.mocked(s.ports.cold).mockImplementation(async mode => mode === 'oss' ? old.promise : page([item('new-local')]));
        s.state.mode = 'oss'; const oldJob = s.controller.modeChanged(); s.state.mode = 'local'; await s.controller.modeChanged();
        old.resolve(page([item('late-oss')])); await oldJob;
        expect(s.state.history.map(h => h.id)).toEqual(['new-local']);
    });
    it('closing the panel invalidates an in-flight page and packs the current window', async () => {
        const s = setup(); await s.controller.start(); const pending = deferred<ReturnType<typeof page>>(); vi.mocked(s.ports.page).mockReturnValue(pending.promise);
        s.state.open = true; s.controller.openChanged(); await drain(); const before = s.state.history;
        s.state.open = false; s.controller.openChanged(); pending.resolve(page([item('late')])); await drain();
        expect(s.state.history).toBe(before); expect(s.ports.pack).toHaveBeenCalled(); expect(s.state.more).toBe(false);
    });
    it('rechecks ownership when a queued React update is finally evaluated', async () => {
        const s = setup(), queue: Array<() => void> = [];
        vi.mocked(s.ports.commit).mockImplementation((update, current) => queue.push(() => { if (current()) s.state.history = update(s.state.history); }));
        await s.controller.start(); s.state.mode = 'oss'; await s.controller.modeChanged();
        queue[0](); expect(s.state.history).toEqual([]); queue[1](); expect(s.state.history[0].id).toBe('oss');
    });
    it('does not fetch pages until the canvas gesture has yielded', async () => {
        const s = setup(); await s.controller.start(); const idle = deferred<void>(); vi.mocked(s.ports.idle).mockReturnValue(idle.promise);
        s.state.open = true; s.controller.openChanged(); await drain(); expect(s.ports.page).not.toHaveBeenCalled();
        idle.resolve(); await drain(); expect(s.ports.page).toHaveBeenCalledOnce();
    });
    it('waits again when a gesture starts while a history page is being read', async () => {
        const s = setup(); await s.controller.start();
        const pending = deferred<ReturnType<typeof page>>(), idle = deferred<void>();
        vi.mocked(s.ports.page).mockReturnValue(pending.promise);
        s.state.open = true; s.controller.openChanged(); await drain();
        const before = s.state.history;
        vi.mocked(s.ports.idle).mockReturnValue(idle.promise);
        pending.resolve(page([item('arrived-during-pan')])); await drain();
        expect(s.state.history).toBe(before);
        idle.resolve(); await drain();
        expect(s.state.history.map(h => h.id)).toEqual(['arrived-during-pan']);
    });
    it('discards a loaded page if the panel closes while waiting for the gesture', async () => {
        const s = setup(); await s.controller.start();
        const pending = deferred<ReturnType<typeof page>>(), idle = deferred<void>();
        vi.mocked(s.ports.page).mockReturnValue(pending.promise);
        s.state.open = true; s.controller.openChanged(); await drain();
        const before = s.state.history;
        vi.mocked(s.ports.idle).mockReturnValue(idle.promise);
        pending.resolve(page([item('late')])); await drain();
        s.state.open = false; s.controller.openChanged(); idle.resolve(); await drain();
        expect(s.state.history).toBe(before);
    });
    it('uses SQL offset + limit even when a page contains duplicate IDs', async () => {
        const s = setup(); await s.controller.start();
        vi.mocked(s.ports.page).mockImplementation(async (_mode, offset) => offset === 0 ? page([item('a'), item('a')], 0, true) : page([item('b')], offset));
        s.state.open = true; s.controller.openChanged(); await drain();
        expect(s.ports.page).toHaveBeenNthCalledWith(2, 'local', 200, 200); expect(s.state.history.map(h => h.id).sort()).toEqual(['a', 'b']);
    });
    it('keeps manual paging available at the full-load safety cap', async () => {
        const s = setup(); await s.controller.start(); vi.mocked(s.ports.page).mockImplementation(async (_mode, offset) => page([item(String(offset))], offset, true));
        s.state.open = true; s.controller.openChanged();
        await vi.waitFor(() => expect(s.ports.heal).toHaveBeenCalledOnce()); await drain();
        expect(s.state.more).toBe(true);
        const pending = deferred<ReturnType<typeof page>>(), idle = deferred<void>(), before = s.state.history;
        vi.mocked(s.ports.page).mockReturnValue(pending.promise);
        const job = s.controller.loadMore(); await drain();
        expect(s.ports.page).toHaveBeenLastCalledWith('local', 20000, 200);
        vi.mocked(s.ports.idle).mockReturnValue(idle.promise);
        pending.resolve(page([item('manual-page')], 20000)); await drain();
        expect(s.state.history).toBe(before); expect(s.state.more).toBe(true);
        idle.resolve(); await job;
        expect(s.state.history.map(h => h.id)).toContain('manual-page'); expect(s.state.more).toBe(false);
    });
    it('unmount rejects a cold result and permits StrictMode-style restart', async () => {
        const s = setup(), old = deferred<ReturnType<typeof page>>(); vi.mocked(s.ports.cold).mockReturnValueOnce(old.promise);
        const job = s.controller.start(); s.controller.dispose(); old.resolve(page([item('late')])); await job; expect(s.state.history).toEqual([]);
        await s.controller.start(); expect(s.state.history[0].id).toBe('local');
    });
    it('a page error can be retried by closing and reopening', async () => {
        const s = setup(); await s.controller.start(); vi.mocked(s.ports.page).mockRejectedValueOnce(Error('read failed'));
        s.state.open = true; s.controller.openChanged(); await drain(); expect(s.ports.error).toHaveBeenCalledOnce();
        s.state.open = false; s.controller.openChanged(); s.state.open = true; s.controller.openChanged(); await drain(); expect(s.ports.heal).toHaveBeenCalledOnce();
    });
    it('a delayed page cannot reinsert a baseline item deleted while the read was pending', async () => {
        const s = setup(); await s.controller.start(); const pending = deferred<ReturnType<typeof page>>();
        vi.mocked(s.ports.page).mockReturnValue(pending.promise); s.state.open = true; s.controller.openChanged(); await drain();
        s.state.history = []; pending.resolve(page([item('local')])); await drain(); expect(s.state.history).toEqual([]);
    });
});

describe('history page reconciliation', () => {
    it('keeps the live generating item including progress and remote task identity', () => {
        const live = item('a', { status: 'generating', progress: 70, remoteTaskId: 'task' });
        expect(mergeHistoryPage([live], [item('a')])[0]).toBe(live);
        expect(reconcileLoadedHistory([live], [item('a')]).items[0]).toBe(live);
    });
    it('never regresses a completed task to a stale generating snapshot', () => {
        const live = item('a', { url: 'https://example.test/result.png' });
        expect(mergeHistoryPage([live], [item('a', { status: 'generating' })])[0]).toBe(live);
    });
    it('preserves richer MJ originals during incremental AND final merge', () => {
        const live = item('a', { mjImages: ['https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/a.png', 'https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/images/b.png'], _globalOssUrlOnly: true, remoteTaskId: 'task' });
        const disk = item('a', { mjImages: ['https://bucket.oss-cn-hangzhou.aliyuncs.com/canvas-materials/thumbnails/a.webp'] });
        const incremental = mergeHistoryPage([live], [disk]); expect(incremental[0].mjImages).toBe(live.mjImages);
        const final = reconcileLoadedHistory(incremental, [disk]); expect(final.items[0].mjImages).toBe(live.mjImages); expect(final.repairedMjFromMemory).toBe(true);
    });
    it('append-only paging neither duplicates nor replaces existing items', () => {
        const live = item('a'); expect(mergeHistoryPage([live], [item('a')], true)).toEqual([live]);
        expect(mergeHistoryPage([live], [item('b'), item('b')], true)).toHaveLength(2);
    });
    it('keeps new completed returns absent from a disk snapshot', () => {
        const initial = item('initial'), fresh = item('fresh');
        const result = reconcileLoadedHistory([initial, fresh], [initial], new Map([['initial', initial]])); expect(result.items).toContain(fresh);
    });
    it('does not resurrect an item deleted since loading began', () => {
        const old = item('deleted'); expect(reconcileLoadedHistory([], [old], new Map([['deleted', old]])).items).toEqual([]);
    });
    it('keeps cloud audio pending disk indexing and missing request metadata', () => {
        const audio = item('audio', { type: 'audio', ossUploaded: true }), live = item('a', { remoteTaskId: 'task' });
        const result = reconcileLoadedHistory([audio, live], [item('a')], new Map([['audio', audio], ['a', live]]));
        expect(result.items).toContain(audio); expect(result.items.find(h => h.id === 'a')?.remoteTaskId).toBe('task');
    });
});
