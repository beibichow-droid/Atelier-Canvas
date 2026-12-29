import { boxSelectClientDeltaToWorld } from '../../utils/boxSelectDragPointer';
import { offsetSelectionDragPositions, type DragPoint, type DragPositions } from './selectionDragGeometry';

export interface SelectionDragSessionPorts {
    current(): boolean;
    frame(callback: () => void): number;
    cancelFrame(id: number): void;
    paint(delta: DragPoint): void;
    refresh?(delta: DragPoint): void;
    edges(delta: DragPoint): void;
    commit(positions: DragPositions): void;
    complete(positions: DragPositions): void;
    rollback(stale: boolean): void;
    release(): void;
    settle(positions: DragPositions): void;
    report(error: unknown): void;
    /** 逐帧吸附；松手不得再调用，否则会跳 */
    snapDelta?(delta: DragPoint): DragPoint;
}

/** Input transaction. Immediate visual paint, coalesced edges, exactly one release. */
export function createSelectionDragSession(origin: DragPoint, scale: DragPoint, anchors: DragPositions, ports: SelectionDragSessionPorts) {
    let active = true, finishing = false, delta = { x: 0, y: 0 };
    let edgeFrame: number | null = null, mountFrame: number | null = null;
    const cancelFrames = () => {
        if (edgeFrame !== null) ports.cancelFrame(edgeFrame);
        if (mountFrame !== null) ports.cancelFrame(mountFrame);
        edgeFrame = mountFrame = null;
    };
    const paint = (point: DragPoint) => {
        let next = boxSelectClientDeltaToWorld(origin, point, scale);
        if (ports.snapDelta) next = ports.snapDelta(next);
        if (next.x === delta.x && next.y === delta.y) return false;
        delta = next;
        ports.paint(delta);
        return true;
    };
    const finish = (commit: boolean, _release?: DragPoint) => {
        if (!active || finishing) return;
        finishing = true; cancelFrames();
        let committed = false, updates: DragPositions = new Map();
        try {
            if (commit && ports.current()) {
                // qiaodomayi：松手不重算。落库用最后一帧 delta，不用 mouseup 再换一次坐标。
                ports.edges(delta);
                updates = offsetSelectionDragPositions(anchors, delta);
                ports.commit(updates);
                if (ports.current()) { ports.complete(updates); committed = true; }
                else ports.rollback(true);
            } else ports.rollback(!ports.current());
        } catch (error) {
            ports.report(error);
            // Recover the current document projection even if a commit or DOM adapter failed.
            try { ports.rollback(true); } catch (recoveryError) { ports.report(recoveryError); }
        } finally {
            active = false;
            try { ports.release(); } catch (error) { ports.report(error); }
        }
        if (committed && ports.current()) {
            try { ports.settle(updates); } catch (error) { ports.report(error); }
        }
    };
    return {
        finish,
        move(point: DragPoint) {
            if (!active || finishing) return;
            if (!ports.current()) { finish(false); return; }
            try {
                const changed = paint(point);
                if (!changed) return;
                if (edgeFrame === null) edgeFrame = ports.frame(() => {
                    edgeFrame = null;
                    if (!active || finishing) return;
                    if (!ports.current()) { finish(false); return; }
                    try { ports.edges(delta); } catch (error) { ports.report(error); finish(false); }
                });
            } catch (error) { ports.report(error); finish(false); }
        },
        refreshAfterMount() {
            if (!active || mountFrame !== null) return;
            mountFrame = ports.frame(() => {
                mountFrame = null;
                if (!active || finishing) return;
                if (!ports.current()) { finish(false); return; }
                try { if (ports.refresh) ports.refresh(delta); else ports.paint(delta); }
                catch (error) { ports.report(error); finish(false); }
            });
        },
    };
}
export type SelectionDragSession = ReturnType<typeof createSelectionDragSession>;
