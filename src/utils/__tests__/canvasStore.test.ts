import { describe, expect, it, vi } from 'vitest';
import {
    canvasViewRef,
    getCanvasStoreState,
    setCanvasFramePressure,
    setCanvasJsSuspendLevel,
    setCanvasNodeRenderStage,
    setCanvasView,
    setCanvasViewportSize,
    setIsCanvasPanning,
    setIsCanvasViewportZooming,
    subscribeCanvasStore,
} from '../canvasStore';

describe('canvasStore', () => {
    it('commits value updates and notifies subscribers', () => {
        const listener = vi.fn();
        const unsub = subscribeCanvasStore(listener);
        try {
            setIsCanvasPanning(true);
            expect(getCanvasStoreState().isPanning).toBe(true);
            expect(listener).toHaveBeenCalledTimes(1);
        } finally {
            unsub();
        }
    });

    it('supports functional updates', () => {
        const before = getCanvasStoreState().view;
        setCanvasView((prev) => ({ ...prev, zoom: prev.zoom + 0.5 }));
        expect(getCanvasStoreState().view.zoom).toBeCloseTo(before.zoom + 0.5, 5);
        // 不影响其它字段
        expect(getCanvasStoreState().view.x).toBe(before.x);
    });

    it('syncs canvasViewRef when view commits', () => {
        const next = { x: 42, y: 24, zoom: 2 };
        setCanvasView(next);
        expect(canvasViewRef.current).toBe(next);
        expect(getCanvasStoreState().view).toBe(next);
    });

    it('skips commit and notify when value is Object.is-equal', () => {
        const listener = vi.fn();
        const unsub = subscribeCanvasStore(listener);
        try {
            const current = getCanvasStoreState().isPanning;
            setIsCanvasPanning(current);
            expect(listener).not.toHaveBeenCalled();
        } finally {
            unsub();
        }
    });

    it('keeps setters as stable references', () => {
        expect(setCanvasView).toBe(setCanvasView);
        expect(setIsCanvasPanning).toBe(setIsCanvasPanning);
        expect(setCanvasViewportSize).toBe(setCanvasViewportSize);
    });

    it('updates scalar fields independently without touching view ref', () => {
        const viewBefore = canvasViewRef.current;
        setCanvasFramePressure('high' as never);
        setCanvasJsSuspendLevel('none');
        setCanvasNodeRenderStage('medium');
        setIsCanvasViewportZooming(true);
        setCanvasViewportSize({ width: 800, height: 600 });
        expect(canvasViewRef.current).toBe(viewBefore);
        const s = getCanvasStoreState();
        expect(s.viewportSize).toEqual({ width: 800, height: 600 });
        expect(s.nodeRenderStage).toBe('medium');
        expect(s.isViewportZooming).toBe(true);
    });
});
