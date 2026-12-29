import { groupDragDelta, type DragPoint } from './groupDragGeometry';

export interface GroupDragSessionPorts {
    frame(callback: () => void): number;
    cancelFrame(id: number): void;
    later(callback: () => void): number;
    cancelLater(id: number): void;
    zoom(): number;
    current(): boolean;
    paint(delta: DragPoint): void;
    edges(delta: DragPoint): void;
    commit(delta: DragPoint): void;
    cleanup(delta: DragPoint, committed: boolean, current: boolean): void;
    release(): void;
    report(error: unknown): void;
}

/** One drag session: pointer input -> at most one paint per frame -> one document commit. */
export function createGroupDragSession(origin: DragPoint, p: GroupDragSessionPorts) {
    let ended = false, pending = origin, frame: number | null = null, blur: number | null = null;
    const delta = () => groupDragDelta(origin, pending, p.zoom());
    const safely = (operation: () => void) => { try { operation(); } catch (error) { p.report(error); } };
    const finish = (requestedCommit: boolean) => {
        if (ended) return;
        ended = true;
        if (frame !== null) { safely(() => p.cancelFrame(frame!)); frame = null; }
        if (blur !== null) { safely(() => p.cancelLater(blur!)); blur = null; }
        const current = p.current(), offset = requestedCommit && current ? delta() : { x: 0, y: 0 };
        let committed = false;
        try {
            // A replaced document must never receive the old session's transforms or coordinates.
            if (current) p.paint(offset);
            if (requestedCommit && current) { p.commit(offset); committed = true; }
        } catch (error) { p.report(error); }
        finally {
            try { safely(() => p.cleanup(offset, committed, current)); }
            finally { safely(p.release); }
        }
    };
    return {
        finish,
        move(point: DragPoint) {
            if (ended) return;
            if (!p.current()) { finish(false); return; }
            pending = point;
            if (frame !== null) return;
            frame = p.frame(() => {
                frame = null;
                if (ended) return;
                if (!p.current()) { finish(false); return; }
                try { const offset = delta(); p.paint(offset); p.edges(offset); }
                catch (error) { p.report(error); finish(false); }
            });
        },
        pointerReleased(buttons: number) { if ((buttons & 1) === 0) finish(true); },
        blur() { if (!ended && blur === null) blur = p.later(() => { blur = null; finish(true); }); },
    };
}
export type GroupDragSession = ReturnType<typeof createGroupDragSession>;
