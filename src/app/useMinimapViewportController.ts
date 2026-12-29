import { useCallback, useLayoutEffect, useRef } from 'react';
import type { ViewState } from '../types';
import { isCanvasLocalCacheMode } from '../utils/canvasStorageMode';
import { applyCanvasWorldViewTransform, primeCanvasWorldCompositor } from '../utils/viewportTransform';
import { beginCanvasInteracting, endCanvasInteracting, notifyCanvasInteractionEnded, publishCanvasView, setCanvasPanning } from '../utils/canvasDragState';
import { getDenseMediaVisibleNodeCount } from '../utils/denseMediaOverview';
import { shouldPrimeCanvasWorldCompositorOnPan } from './canvasInteraction/canvasPanPolicy';
import type { CanvasMinimapHost } from './canvasStage/toCanvasMinimapHostBindings';

/** Minimap viewport session: direct DOM while dragging, one document-view commit on release. */
export function useMinimapViewportController(ports: CanvasMinimapHost) {
    const latest = useRef(ports), mounted = useRef(false), dragging = useRef(false);
    const cancelledDrag = useRef(false);
    const frame = useRef<number | null>(null), owner = useRef<HTMLDivElement | null>(null);
    useLayoutEffect(() => { latest.current = ports; });
    const cancelFrame = useCallback(() => {
        if (frame.current != null) window.cancelAnimationFrame(frame.current);
        frame.current = null;
    }, []);
    const clearClasses = useCallback(() => {
        for (const el of [owner.current, latest.current.canvasRef.current]) {
            el?.classList.remove('canvas-minimap-dragging', 'canvas-panning', 'canvas-local-panning');
        }
        owner.current = null;
    }, []);
    const end = useCallback(() => {
        cancelledDrag.current = false;
        cancelFrame(); clearClasses();
        if (!dragging.current) return;
        dragging.current = false;
        const p = latest.current, view = p.viewRef.current;
        applyCanvasWorldViewTransform(p.worldRef.current, view);
        publishCanvasView(view); p.setView(view);
        setCanvasPanning(false, { skipNotify: true });
        endCanvasInteracting(); notifyCanvasInteractionEnded();
    }, [cancelFrame, clearClasses]);
    useLayoutEffect(() => {
        mounted.current = true;
        // Invalidation cancels, never commits the old project's queued viewport.
        const cancel = () => {
            cancelFrame();
            if (!dragging.current) return;
            clearClasses(); dragging.current = false; cancelledDrag.current = true;
            setCanvasPanning(false, { skipNotify: true });
            endCanvasInteracting(); notifyCanvasInteractionEnded();
        };
        const off = ports.document.subscribe(cancel);
        return () => { mounted.current = false; off(); cancel(); };
    }, [ports.document, cancelFrame, clearClasses]);
    const start = useCallback(() => {
        if (!mounted.current || dragging.current) return;
        cancelledDrag.current = false; dragging.current = true; cancelFrame();
        const el = latest.current.canvasRef.current, local = isCanvasLocalCacheMode();
        owner.current = el;
        el?.classList.toggle('canvas-panning', !local);
        el?.classList.toggle('canvas-local-panning', local);
        el?.classList.add('canvas-minimap-dragging');
        setCanvasPanning(true, { skipNotify: true });
        if (
            shouldPrimeCanvasWorldCompositorOnPan({
                zoom: latest.current.viewRef.current.zoom,
                visibleNodeCount: getDenseMediaVisibleNodeCount(),
            })
        ) {
            primeCanvasWorldCompositor(latest.current.worldRef.current);
        }
        beginCanvasInteracting({ skipBodyClass: local, skipNotify: true });
    }, [cancelFrame]);
    const change = useCallback((view: ViewState) => {
        if (!mounted.current || cancelledDrag.current) return;
        const p = latest.current;
        p.viewRef.current = view;
        applyCanvasWorldViewTransform(p.worldRef.current, view);
        if (dragging.current) return;
        publishCanvasView(view); cancelFrame();
        frame.current = window.requestAnimationFrame(() => { frame.current = null; latest.current.setView(view); });
    }, [cancelFrame]);
    return { start, change, end };
}
