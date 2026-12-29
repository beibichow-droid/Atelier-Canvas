import { beginCanvasInteracting, clearActiveNodeDragIds, endCanvasInteracting, notifyCanvasInteractionEnded, setActiveNodeDragIds } from '../../utils/canvasDragState';
import { createGroupDragSession } from './groupDragSession';
import { createGroupDragVisuals } from './groupDragVisuals';
import type { GroupDragSnapshot, DragPoint } from './groupDragGeometry';
import type { createGroupDragEdges } from './groupDragEdges';
import type { CanvasNode } from '../../types';

export function startGroupDragBrowserSession(snapshot: GroupDragSnapshot, origin: DragPoint, p: {
    edges: ReturnType<typeof createGroupDragEdges>;
    zoom(): number;
    current(): boolean;
    commit(delta: DragPoint): void;
    readLayout(): { nodes: CanvasNode[]; frame?: GroupDragSnapshot['frame'] };
    release(): void;
    report(error: unknown): void;
}) {
    const visuals = createGroupDragVisuals(snapshot);
    const classes = ['canvas-node-dragging', 'canvas-box-select-group-dragging'];
    let interacting = false;
    const session = createGroupDragSession(origin, {
        frame: callback => window.requestAnimationFrame(callback), cancelFrame: id => window.cancelAnimationFrame(id),
        later: callback => window.setTimeout(callback, 0), cancelLater: id => window.clearTimeout(id),
        zoom: p.zoom, current: p.current, paint: visuals.paint, edges: p.edges.move, commit: p.commit, report: p.report,
        cleanup: (delta, committed, current) => {
            try {
                if (!current) { const live = p.readLayout(); visuals.restoreDocument(live.nodes, live.frame); }
                visuals.cleanup(delta, committed, current);
            } finally { p.edges.finish(delta, current); }
        },
        release: () => {
            window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up);
            window.removeEventListener('pointerup', pointer); window.removeEventListener('pointercancel', pointer);
            window.removeEventListener('blur', blur);
            try {
                if (interacting) { interacting = false; endCanvasInteracting(); }
                clearActiveNodeDragIds();
                document.body.classList.remove(...classes); document.getElementById('canvas-bg')?.classList.remove(...classes);
                notifyCanvasInteractionEnded(); p.edges.restore(p.current());
            } finally { p.release(); }
        },
    });
    const move = (event: MouseEvent) => session.move({ x: event.clientX, y: event.clientY });
    const up = () => session.finish(true);
    // Preserve existing semantics: pointercancel / window blur commit, explicit cancel rolls back.
    const pointer = (event: PointerEvent) => session.pointerReleased(event.buttons);
    const blur = () => session.blur();
    try {
        p.edges.begin();
        interacting = true; beginCanvasInteracting(); setActiveNodeDragIds(snapshot.nodeIds);
        document.body.classList.add(...classes); document.getElementById('canvas-bg')?.classList.add(...classes);
        window.addEventListener('mousemove', move, { passive: true }); window.addEventListener('mouseup', up, { passive: true });
        window.addEventListener('pointerup', pointer, { passive: true }); window.addEventListener('pointercancel', pointer, { passive: true });
        window.addEventListener('blur', blur);
    } catch (error) { p.report(error); session.finish(false); }
    return session;
}
