import type { CanvasDoodleStroke } from '../canvasDoodle';
import { getStrokeBounds, rectIntersectsBounds } from '../../utils/doodleGeometry';
import { createDoodleSelectionStore } from './doodleSelectionStore';
import { commitSelectionPoints, selectionBounds, transformSelection } from './doodleSelectionGeometry';
import type { DoodleSelectionBindings, DoodleFrames, DoodlePoint, DoodleStrokeBounds, SelectionEvent, SelectionPreview } from './doodleSelectionTypes';

type Session = {
    kind: 'marquee' | 'transform'; origin: DoodlePoint; additive: boolean; current(): boolean;
    strokes: CanvasDoodleStroke[]; verifiedDocument: CanvasDoodleStroke[]; selection: string[];
    bounds: DoodleStrokeBounds | null; handle?: string; pointerId: number | null;
};
export function createDoodleSelectionRuntime(read: () => DoodleSelectionBindings, frames: DoodleFrames) {
    const store = createDoodleSelectionStore();
    let mounted = false, epoch = 0, session: Session | null = null, frame: number | null = null, pending: MouseEvent | null = null;
    const stopFrame = () => { if (frame !== null) frames.cancel(frame); frame = null; pending = null; };
    const clear = () => { stopFrame(); session = null; store.clear(); };
    const cancel = () => { epoch++; clear(); };
    const guard = () => {
        const lease = read().document.lease(), own = epoch;
        return () => mounted && own === epoch && lease.isCurrent() && !!read().canvasRef.current;
    };
    const enabled = () => read().activeTool === 'doodle' && read().subTool === 'select';
    const native = (event: SelectionEvent): MouseEvent => 'nativeEvent' in event ? event.nativeEvent : event;
    const accepts = (s: Session, event: MouseEvent) => {
        if ('pointerId' in event) {
            if (s.pointerId !== null && s.pointerId !== event.pointerId) return false;
            s.pointerId = event.pointerId as number; return true;
        }
        return s.pointerId === null;
    };
    // Geometry conflicts cancel instead of overwriting another action with a stale drag snapshot.
    const geometryCurrent = (s: Session, strokes = read().strokes) => {
        // Documents are immutable. Do not scan all strokes on each native pointer sample.
        if (s.verifiedDocument === strokes) return true;
        const byId = new Map(strokes.map(stroke => [stroke.id, stroke]));
        const valid = s.strokes.every(original => {
            const current = byId.get(original.id);
            return current?.points === original.points && current.width === original.width;
        });
        if (valid) s.verifiedDocument = strokes;
        return valid;
    };
    const valid = (s: Session) => {
        if (!s.current() || !enabled()) return false;
        if (s.kind === 'marquee') return true;
        if (!geometryCurrent(s)) return false;
        const selected = read().selectedIds;
        if (s.selection === selected) return true;
        const ids = new Set(selected);
        if (selected.length !== s.selection.length || !s.selection.every(id => ids.has(id))) return false;
        s.selection = selected;
        return true;
    };
    const preview = (s: Session, event: MouseEvent): SelectionPreview | null => {
        const point = read().toWorld(event.clientX, event.clientY);
        if (!point) return null;
        if (s.kind === 'marquee') return { points: new Map(), bounds: null, marquee: { x0: s.origin.x, y0: s.origin.y, x1: point.x, y1: point.y } };
        // A click on a handle is not a resize, even if hit inside the handle rather than its center.
        if (point.x === s.origin.x && point.y === s.origin.y) return { points: new Map(s.strokes.map(stroke => [stroke.id, stroke.points])), bounds: s.bounds, marquee: null };
        return transformSelection(s.strokes, s.origin, point, s.bounds!, s.handle);
    };
    const begin = (event: SelectionEvent, ids?: string[], handle?: string, requestedBounds?: DoodleStrokeBounds) => {
        if (event.button !== 0 || session || !enabled()) return false;
        const current = guard(); if (!current()) return false;
        const origin = read().toWorld(event.clientX, event.clientY, { allowLayoutRead: true }); if (!origin) return false;
        const wanted = new Set(ids);
        const strokes = ids ? read().strokes.filter(stroke => wanted.has(stroke.id)) : [];
        if (ids && (!strokes.length || strokes.length !== new Set(ids).size)) return false;
        if (handle && !['nw','ne','se','sw','n','e','s','w'].includes(handle)) return false;
        const eventNative = native(event);
        session = { kind: ids ? 'transform' : 'marquee', origin, strokes, verifiedDocument: read().strokes, bounds: requestedBounds || selectionBounds(strokes), handle,
            selection: read().selectedIds, additive: event.ctrlKey || event.metaKey, current,
            pointerId: 'pointerId' in eventNative ? eventNative.pointerId as number : null };
        const first = preview(session, eventNative); if (first) store.publish(first);
        event.preventDefault(); event.stopPropagation(); return true;
    };
    const finish = (event: MouseEvent) => {
        const s = session; if (!s) return false;
        if (event.button !== 0 || !accepts(s, event)) return true;
        if (!valid(s)) { cancel(); return true; }
        const result = preview(s, event); if (!result) { cancel(); return true; }
        clear();
        const r = read();
        if (result.marquee) {
            const { x0, y0, x1, y1 } = result.marquee;
            if (Math.hypot(x1 - x0, y1 - y0) < 4) {
                if (!s.additive) r.setSelectedIds(previous => s.current() ? [] : previous);
            } else {
                const picked = r.strokes.filter(stroke => rectIntersectsBounds(x0, y0, x1, y1, getStrokeBounds(stroke.points, stroke.width / 2 + 1))).map(stroke => stroke.id);
                r.setSelectedIds(previous => s.current() ? (s.additive ? Array.from(new Set([...previous, ...picked])) : picked) : previous);
            }
        } else {
            r.setStrokes(previous => s.current() && geometryCurrent(s, previous) ? commitSelectionPoints(previous, result.points) : previous);
        }
        return true;
    };
    return {
        store, cancel, guard, finish,
        isActive: () => session !== null,
        beginMarquee: (event: SelectionEvent) => begin(event),
        beginMove: (event: SelectionEvent, ids: string[]) => begin(event, ids),
        beginResize: (event: SelectionEvent, handle: string, ids: string[], bounds: DoodleStrokeBounds) => begin(event, ids, handle, bounds),
        move(event: MouseEvent) {
            const s = session; if (!s || !accepts(s, event)) return;
            if (!valid(s) || !(event.buttons & 1)) { cancel(); return; }
            pending = event;
            if (frame === null) frame = frames.request(() => {
                frame = null; const last = pending; pending = null;
                if (session !== s || !valid(s)) { cancel(); return; }
                if (last) { const result = preview(s, last); if (result) store.publish(result); }
            });
        },
        cancelPointer(event: PointerEvent) { if (session && (session.pointerId === null || session.pointerId === event.pointerId)) cancel(); },
        reconcile() { if (session && !valid(session)) cancel(); },
        activate() { mounted = true; },
        dispose() { mounted = false; cancel(); },
    };
}
export type DoodleSelectionRuntime = ReturnType<typeof createDoodleSelectionRuntime>;
