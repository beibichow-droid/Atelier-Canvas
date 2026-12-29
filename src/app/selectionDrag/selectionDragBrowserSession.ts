import { beginCanvasInteracting, endCanvasInteracting, setActiveNodeDragIds, clearActiveNodeDragIds, notifyCanvasInteractionEnded } from '../../utils/canvasDragState';
import { clearCanvasNodeDragLivePositions, settleCanvasNodeDragLivePositions } from '../../utils/canvasNodeDragLive';
import { syncNodesTransformToPositions } from '../../utils/boxSelectDragChrome';
import { endBoxSelectDragGroupLayer } from '../../utils/boxSelectDragGroupLayer';
import { measureFreshCanvasWorldPerScreen } from '../../utils/canvasRenderScale';
import { finalizeConnectionMountAnimations } from '../../components/Canvas/ConnectionsLayerDirect';
import { createSelectionDragVisuals, setSelectionDragClasses } from './selectionDragVisuals';
import { createSelectionDragEdges } from './selectionDragEdges';
import { createSelectionDragSession } from './selectionDragSession';
import { attachSelectionDragInput } from './selectionDragInput';
import { applyGroupDragSnapDelta, collectSelectionDragPositions, type DragPoint, type DragPositions } from './selectionDragGeometry';
import type { SelectionDragBindings } from './selectionDragTypes';
import { CANVAS_SNAP_GRID_SIZE } from '../../config/canvasGrid';

export function startSelectionDragBrowserSession(
    origin: DragPoint, ids: Set<string>, anchors: DragPositions,
    read: () => SelectionDragBindings, current: () => boolean, alt: boolean,
) {
    const r = read(), zoom = r.viewRef.current.zoom || 1;
    const ratio = measureFreshCanvasWorldPerScreen(zoom, document.getElementById('canvas-bg'));
    const report = (error: unknown) => console.warn('[SelectionDrag] 框选拖拽异常:', error);
    let detach = () => {}, cancelSettle = () => {}, interacting = false;
    let visuals: ReturnType<typeof createSelectionDragVisuals> | undefined;
    const edges = createSelectionDragEdges(ids, anchors, read);
    const release = () => {
        detach(); detach = () => {};
        if (interacting) { interacting = false; endCanvasInteracting(); }
        setSelectionDragClasses(false);
        clearActiveNodeDragIds(); edges.clear();
        r.isDraggingRef.current = false;
        read().onDragActiveChange?.(false);
    };
    const snapToGrid = !!r.snapToGrid;
    const snapGrid = r.snapGrid ?? CANVAS_SNAP_GRID_SIZE;
    const session = createSelectionDragSession(origin, { x: ratio.dx, y: ratio.dy }, anchors, {
        current,
        frame: callback => window.requestAnimationFrame(callback),
        cancelFrame: id => window.cancelAnimationFrame(id),
        paint: delta => visuals?.paint(delta),
        refresh: delta => visuals?.refresh(delta),
        edges: delta => edges.paint(delta),
        snapDelta: snapToGrid
            ? delta => applyGroupDragSnapDelta(delta, anchors, { snapToGrid: true, snapGrid })
            : undefined,
        commit: positions => {
            visuals?.releaseNodes(positions); // Restore React's DOM ownership before flushSync.
            // Install cancellation before any commit/release callback can synchronously
            // replace the project. Timers cannot fire until this release stack returns.
            cancelSettle = settleCanvasNodeDragLivePositions(ids, () => {
                if (!current()) return;
                try {
                    read().onCommitPositions(positions, current);
                    if (current()) syncNodesTransformToPositions(positions);
                } catch (error) { report(error); }
            });
            read().onCommitPositions(positions, current);
        },
        complete: positions => {
            const now = read();
            edges.finish(positions, true);
            visuals?.finishChrome(positions, now.nodesRef.current, now.viewRef.current.zoom || 1);
            finalizeConnectionMountAnimations();
        },
        rollback: stale => {
            cancelSettle();
            const now = read();
            const positions = stale
                ? collectSelectionDragPositions(ids, now.nodesRef.current, (_id, fallback) => fallback) : anchors;
            if (visuals) visuals.releaseNodes(positions);
            else { endBoxSelectDragGroupLayer(positions); syncNodesTransformToPositions(positions); }
            visuals?.finishChrome(positions, now.nodesRef.current, now.viewRef.current.zoom || 1);
            clearCanvasNodeDragLivePositions();
            edges.finish(positions, false);
        },
        release,
        settle: () => {
            // Flush queued API results while live positions still protect the projection.
            notifyCanvasInteractionEnded();
            // A deferred callback can replace the document or begin another gesture.
            // The cancellation handle clears only this revision's positions.
            if (!current()) cancelSettle();
        },
        report,
    });
    try {
        clearCanvasNodeDragLivePositions();
        r.isDraggingRef.current = true;
        setActiveNodeDragIds(ids);
        // Classes precede reparenting so expensive media hides before nodes change parents.
        setSelectionDragClasses(true);
        visuals = createSelectionDragVisuals(ids, anchors, r.nodesRef.current, zoom);
        interacting = true; beginCanvasInteracting();
        read().onDragActiveChange?.(true);
        if (!current()) { session.finish(false); return { finish: session.finish, dispose: () => session.finish(false) }; }
        visuals.paint({ x: 0, y: 0 });
        finalizeConnectionMountAnimations(); edges.begin();
        detach = attachSelectionDragInput(session);
        if (alt || visuals.hasMissingElements()) session.refreshAfterMount();
    } catch (error) { report(error); session.finish(false); }
    return {
        finish: session.finish,
        dispose() { session.finish(false); cancelSettle(); },
    };
}
export type SelectionDragBrowserSession = ReturnType<typeof startSelectionDragBrowserSession>;
