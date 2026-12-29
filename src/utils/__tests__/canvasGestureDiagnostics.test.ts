import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const interaction = vi.hoisted(() => ({ active: false, listener: null as ((active: boolean) => void) | null }));
vi.mock('../canvasDragState', () => ({
    isCanvasViewInteracting: () => interaction.active,
    subscribeCanvasPanActivity: () => () => {},
    subscribeCanvasZoomActivity: () => () => {},
    subscribeCanvasViewInteracting: (listener: (active: boolean) => void) => {
        interaction.listener = listener; listener(interaction.active);
        return () => { interaction.listener = null; };
    },
}));
vi.mock('../displayRefreshRate', () => ({ getDisplayFrameInterval: () => 1000 / 60 }));
import { canvasGestureDiagnostics as diagnostics } from '../canvasGestureDiagnostics';

let now = 0;
let frameId = 0;
const frames = new Map<number, FrameRequestCallback>();
const listeners = new Map<string, () => void>();
const performanceObservers: FakePerformanceObserver[] = [];
const mutationObservers: FakeMutationObserver[] = [];
class FakePerformanceObserver {
    static supportedEntryTypes = ['longtask', 'event'];
    records: PerformanceEntry[] = [];
    disconnect = vi.fn();
    observe = vi.fn();
    constructor(readonly callback: (list: { getEntries: () => PerformanceEntry[] }) => void) { performanceObservers.push(this); }
    takeRecords() { return this.records.splice(0); }
}
class FakeMutationObserver {
    disconnect = vi.fn();
    observe = vi.fn();
    constructor(readonly callback: (records: MutationRecord[]) => void) { mutationObservers.push(this); }
    takeRecords() { return []; }
}
const change = (active: boolean) => { interaction.active = active; interaction.listener?.(active); };
function frame(at: number) {
    now = at;
    const pending = [...frames.values()]; frames.clear();
    for (const callback of pending) callback(at);
}

beforeEach(() => {
    vi.useFakeTimers();
    now = 0; interaction.active = false; frames.clear(); listeners.clear();
    performanceObservers.length = 0; mutationObservers.length = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { frames.set(++frameId, cb); return frameId; });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
    vi.stubGlobal('PerformanceObserver', FakePerformanceObserver);
    vi.stubGlobal('MutationObserver', FakeMutationObserver);
    vi.stubGlobal('document', { hidden: false, querySelector: () => ({}),
        addEventListener: (name: string, cb: () => void) => listeners.set(name, cb),
        removeEventListener: (name: string) => listeners.delete(name) });
});
afterEach(() => { diagnostics.stop(); vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('opt-in canvas gesture diagnostics', () => {
    it('does no sampling until enabled, separates gesture phases, and stops sampling after the tail', () => {
        expect(interaction.listener).toBeNull(); expect(frames.size).toBe(0);
        diagnostics.start(); diagnostics.start();
        expect(performanceObservers).toHaveLength(2); expect(frames.size).toBe(0);
        change(true); frame(16); frame(120); frame(150);
        mutationObservers[0].callback([{ addedNodes: [1, 2], removedNodes: [3] } as unknown as MutationRecord]);
        performanceObservers[0].callback({ getEntries: () => [{ entryType: 'longtask', startTime: 110, duration: 60 } as PerformanceEntry] });
        change(false); frame(170);
        performanceObservers[1].callback({ getEntries: () => [{ entryType: 'event', name: 'pointerup', startTime: 155,
            duration: 40, processingStart: 156, processingEnd: 159 } as PerformanceEventTiming] });
        now = 750; vi.advanceTimersByTime(600);
        const report = diagnostics.report();
        expect(report.current).toBeNull(); expect(report.reports).toHaveLength(1);
        expect(report.reports[0].phases.start.frames).toBe(2);
        expect(report.reports[0].phases.move).toMatchObject({ frames: 1, longTasks: 1, longTaskMs: 60, addedNodes: 2, removedNodes: 1 });
        expect(report.reports[0].phases.settle).toMatchObject({ frames: 1, events: 1, worstEventMs: 40, eventProcessingMs: 3 });
        expect(frames.size).toBe(0);
        diagnostics.stop();
        expect(interaction.listener).toBeNull(); expect(listeners.size).toBe(0);
        expect(performanceObservers.every(observer => observer.disconnect.mock.calls.length === 1)).toBe(true);
    });

    it('does not restart a gesture on duplicate notifications and isolates a new gesture during recovery', () => {
        diagnostics.start(); change(true); frame(20); change(true);
        expect(mutationObservers).toHaveLength(1);
        change(false); now = 80; change(false); change(true);
        expect(diagnostics.report().reports[0].reason).toBe('next-gesture');
        expect(diagnostics.report().current.startedAt).toBe(80);
        vi.advanceTimersByTime(600);
        expect(diagnostics.report().current).not.toBeNull();
        Object.defineProperty(document, 'hidden', { value: true, configurable: true });
        listeners.get('visibilitychange')?.();
        expect(frames.size).toBe(0); expect(diagnostics.report().current).toBeNull();
    });

    it('supports WebViews without performance observers and bounds retained sessions', () => {
        vi.stubGlobal('PerformanceObserver', undefined);
        diagnostics.start();
        for (let i = 0; i < 15; i++) { change(true); change(false); now += 700; vi.advanceTimersByTime(600); }
        const report = diagnostics.report();
        expect(report.supported).toEqual([]); expect(report.reports).toHaveLength(10);
        report.reports.length = 0;
        expect(diagnostics.report().reports).toHaveLength(10);
    });
});
