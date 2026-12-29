import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ begin: vi.fn(), end: vi.fn(),
    pan: new Set<(active: boolean) => void>(), zoom: new Set<(active: boolean) => void>(),
}));
vi.mock('../../utils/canvasDragState', () => ({
    beginCanvasPanelInteraction: () => { state.begin(); return state.end; },
    subscribeCanvasPanActivity: (fn: (active: boolean) => void) => { state.pan.add(fn); fn(false); return () => state.pan.delete(fn); },
    subscribeCanvasZoomActivity: (fn: (active: boolean) => void) => { state.zoom.add(fn); fn(false); return () => state.zoom.delete(fn); },
}));
import { attachHistoryPanelInteraction } from './historyPanelInteraction';

describe('history panel interaction lifetime', () => {
    let container: EventTarget & { toggleAttribute: ReturnType<typeof vi.fn>; removeAttribute: ReturnType<typeof vi.fn> }, host: EventTarget, detach: () => void;
    beforeEach(() => {
        vi.useFakeTimers(); vi.clearAllMocks();
        container = Object.assign(new EventTarget(), { toggleAttribute: vi.fn(), removeAttribute: vi.fn() });
        host = new EventTarget(); vi.stubGlobal('window', host);
        detach = attachHistoryPanelInteraction(container as unknown as HTMLElement);
    });
    afterEach(() => { detach(); vi.useRealTimers(); vi.unstubAllGlobals(); });
    it('coalesces a scroll burst into one activity and releases after settling', () => {
        container.dispatchEvent(new Event('wheel'));
        vi.advanceTimersByTime(100);
        container.dispatchEvent(new Event('scroll'));
        vi.advanceTimersByTime(119);
        expect(state.begin).toHaveBeenCalledOnce(); expect(state.end).not.toHaveBeenCalled();
        expect(container.toggleAttribute).toHaveBeenLastCalledWith('data-history-gesture-active', true);
        vi.advanceTimersByTime(1); expect(state.end).toHaveBeenCalledOnce();
        expect(container.toggleAttribute).toHaveBeenLastCalledWith('data-history-gesture-active', false);
    });
    it('keeps drag active after scroll settles and releases once on drop plus dragend', () => {
        container.dispatchEvent(new Event('scroll'));
        container.dispatchEvent(new Event('dragstart'));
        vi.advanceTimersByTime(500); expect(state.end).not.toHaveBeenCalled();
        host.dispatchEvent(new Event('drop')); host.dispatchEvent(new Event('dragend'));
        expect(state.end).toHaveBeenCalledOnce();
    });
    it.each(['blur', 'unmount'])('cleans up on %s without waiting for a missing dragend', action => {
        container.dispatchEvent(new Event('dragstart')); container.dispatchEvent(new Event('scroll'));
        if (action === 'blur') host.dispatchEvent(new Event('blur')); else detach();
        vi.runAllTimers(); expect(state.end).toHaveBeenCalledOnce();
    });
    it('ignores a cancelled drag', () => {
        const event = new Event('dragstart', { cancelable: true }); event.preventDefault();
        container.dispatchEvent(event); expect(state.begin).not.toHaveBeenCalled();
    });
    it('pauses history animations for ref-only pan and overlapping zoom without beginning another interaction', () => {
        state.pan.forEach(fn => fn(true));
        expect(container.toggleAttribute).toHaveBeenLastCalledWith('data-history-gesture-active', true);
        state.zoom.forEach(fn => fn(true)); state.pan.forEach(fn => fn(false));
        expect(container.toggleAttribute).toHaveBeenLastCalledWith('data-history-gesture-active', true);
        state.zoom.forEach(fn => fn(false));
        expect(container.toggleAttribute).toHaveBeenLastCalledWith('data-history-gesture-active', false);
        expect(state.begin).not.toHaveBeenCalled();
        detach();
        expect(state.pan.size).toBe(0); expect(state.zoom.size).toBe(0);
    });
});
