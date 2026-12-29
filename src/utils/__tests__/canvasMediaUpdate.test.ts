import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    deferCanvasReactUpdateUntilIdle, discardDeferredCanvasReactUpdates,
    resetCanvasInteracting, scheduleCanvasMediaUpdate, setCanvasPanning, setCanvasZooming,
} from '../canvasDragState';

describe('local preview display commits', () => {
    let frames: Map<number, FrameRequestCallback>;
    let nextFrame: number;
    const tick = () => {
        const batch = [...frames.values()];
        frames.clear();
        batch.forEach((fn) => fn(performance.now()));
    };
    beforeEach(() => {
        vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
        frames = new Map(); nextFrame = 0;
        vi.stubGlobal('window', { setTimeout, clearTimeout, dispatchEvent: vi.fn() });
        vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { frames.set(++nextFrame, fn); return nextFrame; });
        vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
    });
    afterEach(() => {
        discardDeferredCanvasReactUpdates();
        setCanvasPanning(false, { skipNotify: true });
        setCanvasZooming(false, { skipNotify: true });
        resetCanvasInteracting({ force: true });
        vi.advanceTimersByTime(1000);
        vi.useRealTimers(); vi.unstubAllGlobals();
    });

    it('spreads idle completions across frames and cancels obsolete display work', () => {
        const shown: number[] = [];
        const cancels = Array.from({ length: 7 }, (_, i) => scheduleCanvasMediaUpdate(() => shown.push(i)));
        cancels[2]();
        expect(shown).toEqual([]);
        tick(); expect(shown).toEqual([0, 1]);
        tick(); expect(shown).toEqual([0, 1, 3, 4]);
        tick(); expect(shown).toEqual([0, 1, 3, 4, 5, 6]);
    });

    it('waits for overlapping DOM-direct gestures and gives generation completion priority', () => {
        const shown: string[] = [];
        setCanvasPanning(true, { skipNotify: true });
        setCanvasZooming(true, { skipNotify: true });
        Array.from({ length: 5 }, (_, i) => scheduleCanvasMediaUpdate(() => shown.push(`preview${i}`)));
        deferCanvasReactUpdateUntilIdle(() => shown.push('generation'));
        tick(); expect(shown).toEqual([]);
        setCanvasPanning(false, { skipNotify: true });
        vi.advanceTimersByTime(400); tick(); expect(shown).toEqual([]);
        setCanvasZooming(false, { skipNotify: true });
        tick(); expect(shown).toEqual([]);
        vi.advanceTimersByTime(400); tick();
        expect(shown).toEqual(['generation', 'preview0']);
        setCanvasPanning(true, { skipNotify: true });
        tick(); expect(shown).toHaveLength(2);
        setCanvasPanning(false, { skipNotify: true });
        vi.advanceTimersByTime(400); tick();
        expect(shown).toHaveLength(4);
    });

    it('discards every preview on project switch without invoking old callbacks', () => {
        const callback = vi.fn();
        Array.from({ length: 300 }, () => scheduleCanvasMediaUpdate(callback));
        expect(discardDeferredCanvasReactUpdates()).toBe(300);
        tick(); expect(callback).not.toHaveBeenCalled();
    });
});
