import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    deferCanvasReactUpdate,
    deferCanvasReactUpdateUntilIdle,
    discardDeferredCanvasReactUpdates,
    flushDeferredCanvasReactUpdates,
    getCanvasZooming,
    resetCanvasInteracting,
    setCanvasPanning,
    setCanvasZooming,
    subscribeCanvasZooming,
} from '../canvasDragState';
import {
    registerDisplayUrlAssetId,
    releaseAllDisplayUrlBlobMappings,
} from '../helpers';

describe('empty canvas session release', () => {
    beforeEach(() => {
        vi.stubGlobal('window', { setTimeout, clearTimeout, dispatchEvent: vi.fn() });
        vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
        vi.stubGlobal('cancelAnimationFrame', vi.fn());
    });

    afterEach(() => {
        discardDeferredCanvasReactUpdates();
        setCanvasPanning(false);
        resetCanvasInteracting({ force: true });
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('discards deferred closures without executing them', () => {
        const completed = vi.fn();
        const progress = vi.fn();
        setCanvasPanning(true);
        deferCanvasReactUpdateUntilIdle(completed);
        deferCanvasReactUpdate(progress, 'deleted-node');

        expect(discardDeferredCanvasReactUpdates()).toBe(2);
        flushDeferredCanvasReactUpdates();
        expect(completed).not.toHaveBeenCalled();
        expect(progress).not.toHaveBeenCalled();
    });

    it('force reset reconciles a zoom subscriber left true by skipNotify', () => {
        const rafQueue: FrameRequestCallback[] = [];
        vi.mocked(requestAnimationFrame).mockImplementation((cb) => {
            rafQueue.push(cb);
            return rafQueue.length;
        });
        const observed: boolean[] = [];
        const unsubscribe = subscribeCanvasZooming((zooming) => observed.push(zooming));

        try {
            setCanvasZooming(true);
            rafQueue.shift()?.(performance.now());
            expect(observed.at(-1)).toBe(true);

            // 平移/待定点击打断缩放时会走这个分支：ref 已 false，但 React 仍是 true。
            setCanvasZooming(false, { skipDeferredFlush: true, skipNotify: true });
            expect(getCanvasZooming()).toBe(false);
            expect(observed.at(-1)).toBe(true);

            resetCanvasInteracting({ force: true });
            expect(observed.at(-1)).toBe(false);
        } finally {
            unsubscribe();
        }
    });

    it('revokes mapped display URLs once the canvas has no consumers', () => {
        const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
        registerDisplayUrlAssetId('blob:generated-preview', 'asset-1');

        expect(releaseAllDisplayUrlBlobMappings()).toBe(1);
        expect(revoke).toHaveBeenCalledWith('blob:generated-preview');
        expect(releaseAllDisplayUrlBlobMappings()).toBe(0);
    });
});
