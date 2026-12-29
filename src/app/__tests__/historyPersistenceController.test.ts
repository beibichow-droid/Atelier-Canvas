import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
import { createHistoryPersistenceController, type HistoryPersistenceRuntime } from '../history/historyPersistenceController';

const item = (id: string, status: HistoryItem['status'] = 'generating') => ({ id, type: 'image', status, prompt: 'test', progress: 0 } as HistoryItem);
function setup() {
    const r: HistoryPersistenceRuntime = {
        delay: 600, interacting: vi.fn(() => false), schedule: (fn, delay) => Number(setTimeout(fn, delay)),
        cancel: (timer) => clearTimeout(timer), migrate: vi.fn(async () => true), filter: (items) => items,
        persist: vi.fn(async () => {}), report: vi.fn(),
    };
    return { r, controller: createHistoryPersistenceController(r) };
}
describe('history persistence scheduling', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());
    it('cannot overwrite storage with the startup empty array before hydration', async () => {
        const s = setup(); s.controller.observe([item('old')], [], false);
        await s.controller.flush([], false); await vi.runAllTimersAsync();
        expect(s.r.persist).not.toHaveBeenCalled(); expect(s.r.migrate).not.toHaveBeenCalled();
    });
    it('debounces meaningful changes, but pure progress schedules no persistence', async () => {
        const s = setup(), old = [item('a')];
        s.controller.observe(old, [{ ...old[0], progress: 40 }], true);
        await vi.runAllTimersAsync(); expect(s.r.persist).not.toHaveBeenCalled();
        s.controller.observe(old, [{ ...old[0], url: 'first' }], true);
        s.controller.observe(old, [{ ...old[0], url: 'last' }], true);
        await vi.advanceTimersByTimeAsync(600);
        expect(s.r.persist).toHaveBeenCalledExactlyOnceWith([expect.objectContaining({ url: 'last' })]);
    });
    it('defers structural saves during canvas interaction and applies delete filtering at write time', async () => {
        const s = setup(); vi.mocked(s.r.interacting).mockReturnValue(true);
        s.controller.observe([], [item('keep'), item('deleted')], true);
        await vi.advanceTimersByTimeAsync(1800); expect(s.r.persist).not.toHaveBeenCalled();
        s.r.filter = (items) => items.filter((h) => h.id !== 'deleted');
        vi.mocked(s.r.interacting).mockReturnValue(false);
        await vi.advanceTimersByTimeAsync(600);
        expect(s.r.persist).toHaveBeenCalledExactlyOnceWith([item('keep')]);
    });
    it('writes every terminal delta promptly and replaces an older delayed generating snapshot', async () => {
        const s = setup(), old = [item('a'), item('b')], done = [item('a', 'completed'), item('b', 'failed')];
        s.controller.observe([], old, true); s.controller.observe(old, done, true);
        await vi.advanceTimersByTimeAsync(0);
        expect(s.r.persist).toHaveBeenCalledExactlyOnceWith(done);
        await vi.advanceTimersByTimeAsync(600);
        expect(vi.mocked(s.r.persist).mock.calls.map(([items]) => items)).toEqual([done, done]);
    });
    it('serializes in-flight writes so an older pending write cannot finish after its newer result', async () => {
        const s = setup(); let release!: () => void;
        vi.mocked(s.r.persist).mockImplementationOnce(() => new Promise<void>((resolve) => { release = resolve; }));
        const first = s.controller.flush([item('a')], true);
        await vi.advanceTimersByTimeAsync(0);
        const next = s.controller.flush([item('a', 'completed'), item('b', 'failed')], true);
        expect(s.r.persist).toHaveBeenCalledOnce();
        release(); await Promise.all([first, next]);
        expect(vi.mocked(s.r.persist).mock.calls[1][0].map((h) => h.status)).toEqual(['completed', 'failed']);
    });
    it('exit flush replaces debounce work; dispose cancels callbacks without replay on remount', async () => {
        const s = setup(); s.controller.observe([], [item('a')], true);
        await s.controller.flush([item('a', 'completed')], true);
        await vi.runAllTimersAsync(); expect(s.r.persist).toHaveBeenCalledOnce();
        s.controller.observe([], [item('b')], true); s.controller.dispose(); s.controller.activate();
        await vi.runAllTimersAsync(); expect(s.r.persist).toHaveBeenCalledOnce();
    });
    it('retries quota failure once and reports failures without leaving later work blocked', async () => {
        const s = setup();
        vi.mocked(s.r.persist).mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
        await s.controller.flush([item('a')], true); expect(s.r.persist).toHaveBeenCalledTimes(2);
        vi.mocked(s.r.migrate).mockRejectedValueOnce(new Error('migration failed'));
        await s.controller.flush([item('b')], true); expect(s.r.report).toHaveBeenCalledOnce();
        await s.controller.flush([item('c')], true);
        expect(s.r.persist).toHaveBeenLastCalledWith([item('c')]);
    });
});
