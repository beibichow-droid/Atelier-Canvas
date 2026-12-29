import { describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
import { createHistoryWriteController, type HistoryWritePorts } from '../history/historyWriteController';
import { createHistoryRuntimeSyncQueue } from '../history/historyRuntimeSyncQueue';
import { createHistoryLoadController } from '../history/historyLoadController';

const item = (id: string, extra: Partial<HistoryItem> = {}) => ({ id, type: 'image', status: 'generating', progress: 0, prompt: 'test', ...extra } as HistoryItem);
function setup(initial: HistoryItem[] = []) {
    const ports: HistoryWritePorts = { current: { current: initial }, publish: vi.fn(), sync: vi.fn(), deleted: vi.fn(), duplicate: vi.fn(),
        open: () => true, heal: items => items, pack: items => items };
    return { ports, controller: createHistoryWriteController(ports) };
}

describe('history command boundary', () => {
    it('resolves consecutive functional writes against accepted history even before React publishes', () => {
        const s = setup(); s.controller.write(prev => [...prev, item('a')]); s.controller.write(prev => [...prev, item('b')]);
        expect(s.ports.current.current.map(h => h.id)).toEqual(['a', 'b']);
        expect(vi.mocked(s.ports.publish).mock.calls[1][0]).toBe(s.ports.current.current);
        // React gets values, not side-effectful updater functions that it could replay.
        expect(vi.mocked(s.ports.publish).mock.calls.every(([value]) => Array.isArray(value))).toBe(true);
    });
    it('accepts a completed callback after a queued storage load without losing either result', () => {
        const s = setup([item('live')]); s.controller.write(prev => [...prev, item('disk')], 'storage');
        s.controller.write(prev => prev.map(h => h.id === 'live' ? { ...h, status: 'completed' } : h));
        expect(s.ports.current.current).toEqual([item('live', { status: 'completed' }), item('disk')]);
    });
    it('integrates with the real loader: startup preserves callbacks and mode switches reject late reads', async () => {
        const s = setup(); let mode: 'local' | 'oss' = 'local';
        let resolveCold!: (page: any) => void;
        const cold = new Promise<any>(resolve => { resolveCold = resolve; });
        const page = (id: string) => ({ items: [item(id, { status: 'completed' })], offset: 0, limit: 200, total: 1, hasMore: false });
        const loader = createHistoryLoadController({
            mode: () => mode, open: () => false, hydrated: { current: false }, read: () => s.ports.current.current,
            cold: async selected => selected === 'local' ? cold : page('oss'), page: async () => page('unused'),
            pack: rows => rows, heal: rows => rows, repaired: () => {}, hasMore: () => {},
            commit: (update, current) => { if (current()) s.controller.write(prev => current() ? update(prev) : prev, 'storage'); },
            idle: async () => {}, yieldMain: async () => {}, error: error => { throw error; },
        });
        const startup = loader.start(); s.controller.write([item('live', { status: 'completed' })]);
        mode = 'oss'; await loader.modeChanged(); resolveCold(page('late-local')); await startup;
        expect(s.ports.current.current.map(h => h.id).sort()).toEqual(['live', 'oss']);
        expect(vi.mocked(s.ports.deleted).mock.calls.every(([removed]) => !removed.length)).toBe(true);
        s.controller.write(prev => prev.filter(h => h.id !== 'live'));
        expect(s.ports.deleted).toHaveBeenLastCalledWith([item('live', { status: 'completed' })]);
        loader.dispose();
    });
    it('storage/no-op origin cannot leak into the next user deletion', () => {
        const a = item('a'), b = item('b'), s = setup([a, b]);
        s.controller.write(prev => prev, 'storage'); s.controller.write([b]);
        expect(s.ports.deleted).toHaveBeenLastCalledWith([a]);
    });
    it('progress bursts do not publish React history and keep runtime updates', () => {
        const original = [item('a')], s = setup(original);
        for (let progress = 1; progress <= 100; progress++) s.controller.write(prev => prev.map(h => ({ ...h, progress })));
        expect(s.ports.publish).not.toHaveBeenCalled(); expect(s.ports.current.current).toBe(original);
        expect(s.ports.sync).toHaveBeenLastCalledWith([item('a', { progress: 100 })]);
    });
    it('does not enqueue side effects when a command throws before accepting its snapshot', () => {
        const s = setup([item('a')]);
        expect(() => s.controller.write(() => { throw new Error('bad command'); })).toThrow('bad command');
        expect(s.ports.current.current).toEqual([item('a')]); expect(s.ports.publish).not.toHaveBeenCalled(); expect(s.ports.sync).not.toHaveBeenCalled();
    });
    it('ignores writes after disposal and supports effect replay activation', () => {
        const s = setup(); s.controller.dispose(); const updater = vi.fn(() => [item('ignored')]);
        s.controller.write(updater); expect(updater).not.toHaveBeenCalled(); s.controller.activate(); s.controller.write([item('valid')]);
        expect(s.ports.current.current.map(h => h.id)).toEqual(['valid']);
    });
});

describe('history runtime coalescing', () => {
    const setupQueue = () => {
        const callbacks: Array<() => void> = [], sync = vi.fn(), report = vi.fn();
        return { callbacks, sync, report, queue: createHistoryRuntimeSyncQueue({ defer: fn => callbacks.push(fn), sync, report }) };
    };
    it('coalesces a progress burst by ID and lets a terminal result replace pending progress', () => {
        const s = setupQueue();
        for (let progress = 0; progress < 100; progress++) s.queue.enqueue([item('a', { progress })]);
        s.queue.enqueue([item('a', { status: 'completed', progress: 100 }), item('b')]);
        expect(s.callbacks).toHaveLength(1); expect(s.sync).not.toHaveBeenCalled(); s.callbacks[0]();
        expect(s.sync.mock.calls.map(([h]) => h)).toEqual([item('a', { status: 'completed', progress: 100 }), item('b')]);
    });
    it('does not let a pre-unmount microtask flush a reactivated queue', () => {
        const s = setupQueue(); s.queue.enqueue([item('old')]); s.queue.dispose(); s.queue.activate(); s.queue.enqueue([item('new')]);
        s.callbacks[0](); expect(s.sync).not.toHaveBeenCalled(); s.callbacks[1](); expect(s.sync).toHaveBeenCalledExactlyOnceWith(item('new'));
    });
    it('schedules reentrant updates into another microtask', () => {
        const s = setupQueue(); s.sync.mockImplementationOnce(() => s.queue.enqueue([item('b')]));
        s.queue.enqueue([item('a')]); s.callbacks[0](); expect(s.callbacks).toHaveLength(2); s.callbacks[1](); expect(s.sync).toHaveBeenCalledTimes(2);
    });
    it('reports a failed subscriber and continues syncing other tasks', () => {
        const s = setupQueue(); s.sync.mockImplementationOnce(() => { throw new Error('subscriber'); });
        s.queue.enqueue([item('a'), item('b')]); s.callbacks[0](); expect(s.report).toHaveBeenCalledOnce(); expect(s.sync).toHaveBeenLastCalledWith(item('b'));
    });
});
