import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';

// Adapter/host binding test. Real React scheduling is exercised by the browser regression page.
const host = vi.hoisted(() => ({ publish: vi.fn(), sync: vi.fn(), ids: vi.fn(), urls: vi.fn(), flush: vi.fn(async () => {}),
    cleanup: [] as Array<() => void>, microtasks: [] as Array<() => void>, timers: [] as Array<() => void> }));
vi.mock('react', () => ({
    useState: (initial: unknown) => [typeof initial === 'function' ? initial() : initial, host.publish],
    useRef: (current: unknown) => ({ current }), useCallback: (fn: unknown) => fn,
    useLayoutEffect: (effect: () => () => void) => { host.cleanup.push(effect()); },
}));
vi.mock('../../stores/taskRuntimeStore', () => ({ taskRuntimeStore: { syncHistoryItem: host.sync } }));
vi.mock('../../utils/historyPanelOpenStore', () => ({ getIsHistoryOpen: () => true }));
vi.mock('../../utils/historyListLoadPolicy', () => ({ packHistoryForClosedPanelMemory: (items: unknown) => items }));
vi.mock('../../utils/historyPersistence', () => ({ addDeletedHistoryIds: host.ids, addDeletedHistoryUrls: host.urls }));
vi.mock('../history/useHistoryPersistence', () => ({ useHistoryPersistence: () => ({ flush: host.flush }) }));
vi.mock('../history/useHistoryTerminalEvents', () => ({ useHistoryTerminalEvents: () => {} }));
import { useHistoryState } from '../history/useHistoryState';

const item = (id: string, status: HistoryItem['status'] = 'generating') => ({ id, status, type: 'image', prompt: id, progress: 0 } as HistoryItem);
describe('history React adapter host bindings', () => {
    beforeEach(() => {
        vi.clearAllMocks(); host.cleanup.length = 0; host.microtasks.length = 0; host.timers.length = 0;
        vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn(), clearTimeout: vi.fn(),
            setTimeout: (fn: () => void) => { host.timers.push(fn); return host.timers.length; } });
        vi.stubGlobal('queueMicrotask', function (this: unknown, fn: () => void) {
            // Browser host methods reject an arbitrary ports object as their receiver.
            if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
            host.microtasks.push(fn);
        });
    });
    afterEach(() => { for (const cleanup of host.cleanup) cleanup(); vi.unstubAllGlobals(); });
    it('invokes browser microtasks with a valid receiver for both runtime and deletion work', () => {
        const state = useHistoryState();
        expect(() => state.setHistoryFromStorage([item('a'), item('b')])).not.toThrow();
        expect(() => state.setHistory(prev => prev.filter(h => h.id !== 'a'))).not.toThrow();
        while (host.microtasks.length) host.microtasks.shift()!();
        expect(host.sync).toHaveBeenCalledWith(item('b')); expect(host.ids).toHaveBeenCalledExactlyOnceWith(['a']);
        expect(host.urls).toHaveBeenCalledExactlyOnceWith([item('a')]);
    });
    it('reads accepted history at deletion flush time, not the snapshot captured by the delete command', async () => {
        const state = useHistoryState(); state.historyHydratedRef.current = true;
        state.setHistoryFromStorage([item('old')]); state.setHistory([]); state.setHistory(prev => [...prev, item('fresh', 'completed')]);
        host.timers[0](); await Promise.resolve();
        expect(host.flush).toHaveBeenCalledWith(state.historyRef.current, true);
        expect(state.historyRef.current.map(h => h.id)).toEqual(['fresh']);
    });
    it('preserves the setter contract while bypassing React publication for pure progress', () => {
        const state = useHistoryState(); state.setHistory([item('a')]); host.publish.mockClear();
        for (let progress = 1; progress < 100; progress++) state.setHistory(prev => prev.map(h => ({ ...h, progress })));
        expect(host.publish).not.toHaveBeenCalled(); while (host.microtasks.length) host.microtasks.shift()!();
        expect(host.sync).toHaveBeenCalledExactlyOnceWith({ ...item('a'), progress: 99 });
    });
});
