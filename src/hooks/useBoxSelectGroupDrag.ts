import { useCallback, useLayoutEffect, useRef } from 'react';
import { resolveNodeWorldPosition } from '../utils/boxSelectDragChrome';
import { interruptZoomSettleForGesture } from './useCanvasZoom';
import { collectSelectionDragPositions } from '../app/selectionDrag/selectionDragGeometry';
import { startSelectionDragBrowserSession, type SelectionDragBrowserSession } from '../app/selectionDrag/selectionDragBrowserSession';
import type { BoxSelectGroupDragOptions, SelectionDragBindings } from '../app/selectionDrag/selectionDragTypes';

export type { BoxSelectGroupDragOptions } from '../app/selectionDrag/selectionDragTypes';
export { BOX_SELECT_GROUP_LAYER_MIN_COUNT, shouldUseBoxSelectDragGroupLayer } from '../utils/boxSelectDragGroupLayer';

/** React lifecycle adapter. Gesture state and scheduled work never live in App state. */
export function useBoxSelectGroupDrag(bindings: SelectionDragBindings) {
    const latest = useRef(bindings), active = useRef<SelectionDragBrowserSession | null>(null), epoch = useRef(0);
    useLayoutEffect(() => { latest.current = bindings; });
    const cancelDrag = useCallback(() => {
        active.current?.dispose();
        active.current = null;
        epoch.current++;
    }, []);
    useLayoutEffect(() => {
        const unsubscribe = bindings.document.subscribe(cancelDrag);
        return () => { unsubscribe(); cancelDrag(); };
    }, [bindings.document, cancelDrag]);
    const startDrag = useCallback((clientX: number, clientY: number, options?: BoxSelectGroupDragOptions) => {
        cancelDrag();
        const r = latest.current, lease = r.document.lease(), own = ++epoch.current;
        const current = () => epoch.current === own && lease.isCurrent();
        if (!current() || r.selectedNodeIdsRef.current.size < 2) return false;
        interruptZoomSettleForGesture();
        let ids = new Set(r.selectedNodeIdsRef.current);
        // Keep the drag guard raised during the Alt flushSync, as in the original interaction.
        r.isDraggingRef.current = true;
        try {
            // Preserve Alt behavior: a refused duplicate falls back to moving the originals.
            const copy = options?.altKey ? r.onDuplicateForAltDrag?.() : null;
            if (!current()) { r.isDraggingRef.current = false; return false; }
            if (copy) ids = copy.copyIds;
            const anchors = copy?.initialPositions ?? collectSelectionDragPositions(ids, r.nodesRef.current, resolveNodeWorldPosition);
            if (!anchors.size) { r.isDraggingRef.current = false; return false; }
            active.current = startSelectionDragBrowserSession(
                { x: clientX, y: clientY }, ids, anchors, () => latest.current, current, !!options?.altKey,
            );
            return r.isDraggingRef.current;
        } catch (error) {
            r.isDraggingRef.current = false;
            console.warn('[SelectionDrag] 框选拖拽启动失败:', error);
            return false;
        }
    }, [cancelDrag]);
    return { startDrag, cancelDrag };
}
