import { describe, expect, it, vi } from 'vitest';
import { createCanvasAgentSnapshotPublisher, type CanvasAgentSnapshotPublisherRuntime } from '../canvasAgent/canvasAgentSnapshotPublisher';

function setup(useIdle = true, canCancelIdle = true) {
    let hot = false;
    let sequence = 0;
    const timers = new Map<number, { callback: () => void; delay: number }>();
    const idles = new Map<number, () => void>();
    const runtime: CanvasAgentSnapshotPublisherRuntime = {
        isInteracting: () => hot,
        publish: vi.fn(), onError: vi.fn(),
        setTimer: vi.fn((callback, delay) => { const id = ++sequence; timers.set(id, { callback, delay }); return id; }),
        clearTimer: vi.fn((id) => { timers.delete(id); }),
        requestIdle: useIdle ? vi.fn((callback) => { const id = ++sequence; idles.set(id, callback); return id; }) : undefined,
        cancelIdle: canCancelIdle ? vi.fn((id) => { idles.delete(id); }) : undefined,
    };
    return {
        runtime, publisher: createCanvasAgentSnapshotPublisher(runtime),
        timers, idles, setHot: (value: boolean) => { hot = value; },
        runTimer: () => { const [id, task] = [...timers][0]; timers.delete(id); task.callback(); },
        runIdle: () => { const [id, callback] = [...idles][0]; idles.delete(id); callback(); },
    };
}

describe('canvas agent snapshot publisher', () => {
    it('does not read or publish snapshots during gestures, then publishes once at idle', () => {
        const s = setup();
        s.setHot(true);
        s.publisher.flush();
        s.publisher.flush();
        expect(s.timers.size).toBe(1);
        expect([...s.timers.values()][0].delay).toBe(300);
        s.runTimer();
        expect(s.runtime.publish).not.toHaveBeenCalled();
        expect(s.runtime.requestIdle).not.toHaveBeenCalled();
        s.setHot(false);
        s.runTimer();
        expect(s.runtime.requestIdle).toHaveBeenCalledWith(expect.any(Function), 8000);
        s.runIdle();
        expect(s.runtime.publish).toHaveBeenCalledOnce();
    });

    it('rechecks interaction at idle execution, including release settling', () => {
        const s = setup();
        s.publisher.flush();
        s.setHot(true);
        s.runIdle();
        expect(s.runtime.publish).not.toHaveBeenCalled();
        expect(s.timers.size).toBe(1);
        s.setHot(false);
        s.runTimer();
        s.runIdle();
        expect(s.runtime.publish).toHaveBeenCalledOnce();
    });

    it.each([true, false])('ignores stale idle callbacks when cancellation support is %s', (canCancel) => {
        const s = setup(true, canCancel);
        s.publisher.flush();
        const stale = [...s.idles.values()][0];
        s.publisher.flush();
        stale();
        expect(s.runtime.publish).not.toHaveBeenCalled();
        const callbacks = [...s.idles.values()];
        const newest = callbacks[callbacks.length - 1];
        newest();
        expect(s.runtime.publish).toHaveBeenCalledOnce();
    });

    it('uses the 120ms fallback and still rechecks interaction', () => {
        const s = setup(false);
        s.publisher.flush();
        expect([...s.timers.values()][0].delay).toBe(120);
        s.setHot(true);
        s.runTimer();
        expect([...s.timers.values()][0].delay).toBe(300);
        s.setHot(false);
        s.runTimer();
        s.runTimer();
        expect(s.runtime.publish).toHaveBeenCalledOnce();
    });

    it.each([true, false])('disposes pending callbacks and rejects future flushes (idle=%s)', (useIdle) => {
        const s = setup(useIdle);
        s.publisher.flush();
        const stale = useIdle ? [...s.idles.values()][0] : [...s.timers.values()][0].callback;
        s.publisher.dispose();
        stale();
        s.publisher.flush();
        expect(s.runtime.publish).not.toHaveBeenCalled();
        expect(s.idles.size + s.timers.size).toBe(0);
    });

    it('invalidates stale retry timers after another flush', () => {
        const s = setup();
        s.setHot(true);
        s.publisher.flush();
        const stale = [...s.timers.values()][0].callback;
        s.setHot(false);
        s.publisher.flush();
        stale();
        expect(s.idles.size).toBe(1);
        s.runIdle();
        expect(s.runtime.publish).toHaveBeenCalledOnce();
    });

    it.each(['sync', 'async'])('contains %s publication failures without breaking the next flush', async (kind) => {
        const s = setup();
        const error = new Error('bridge unavailable');
        vi.mocked(s.runtime.publish).mockImplementationOnce(() => {
            if (kind === 'sync') throw error;
            return Promise.reject(error);
        });
        s.publisher.flush();
        s.runIdle();
        await Promise.resolve();
        expect(s.runtime.onError).toHaveBeenCalledWith(error);
        s.publisher.flush();
        s.runIdle();
        expect(s.runtime.publish).toHaveBeenCalledTimes(2);
    });
});
