import { expect, it, vi } from 'vitest';
import {
    toCanvasZoomHost,
    toCanvasZoomLock,
    toCanvasZoomOverlay,
    toCanvasZoomViewport,
} from './toCanvasZoomHostBindings';

it('keeps zoom viewport on viewRef/setView without effectiveView or world pan flag', () => {
    const view = { x: 1, y: 2, zoom: 1 };
    const onViewFrame = vi.fn();
    const viewport = toCanvasZoomViewport({
        canvasRef: { current: null },
        canvasContentRef: { current: null },
        viewRef: { current: view },
        setView: vi.fn(),
        onViewFrame,
    });
    expect(viewport.viewRef.current).toBe(view);
    expect(viewport.onViewFrame).toBe(onViewFrame);
    expect('effectiveView' in viewport).toBe(false);
    expect('isPanning' in viewport).toBe(false);
    expect('isCanvasPanningActive' in viewport).toBe(false);
    expect('isZoomLocked' in viewport).toBe(false);
    expect('canvasMounted' in viewport).toBe(false);
    expect('generate' in viewport).toBe(false);
});

it('keeps lock and overlay-unmount on separate bags', () => {
    const lock = toCanvasZoomLock({ isZoomLocked: true });
    const overlay = toCanvasZoomOverlay({
        nodeCount: 40,
        canvasMounted: false,
    });
    expect(lock.isZoomLocked).toBe(true);
    expect('canvasMounted' in lock).toBe(false);
    expect('canvasSuspendedForOverlay' in overlay).toBe(false);
    expect(overlay.canvasMounted).toBe(false);
    expect(overlay.nodeCount).toBe(40);
    expect('isZoomLocked' in overlay).toBe(false);
    expect('onViewFrame' in overlay).toBe(false);
    expect('generate' in overlay).toBe(false);
});

it('assembles one zoom host without world pan or overlay-suspend raw flags', () => {
    const view = { x: 1, y: 2, zoom: 1 };
    const onViewFrame = vi.fn();
    const host = toCanvasZoomHost({
        canvasRef: { current: null },
        canvasContentRef: { current: null },
        viewRef: { current: view },
        setView: vi.fn(),
        onViewFrame,
        isZoomLocked: false,
        nodeCount: 12,
        canvasMounted: true,
    });
    expect(host.onViewFrame).toBe(onViewFrame);
    expect(host.canvasMounted).toBe(true);
    expect(host.isZoomLocked).toBe(false);
    expect('isPanning' in host).toBe(false);
    expect('isCanvasPanningActive' in host).toBe(false);
    expect('canvasSuspendedForOverlay' in host).toBe(false);
    expect('generate' in host).toBe(false);
});
