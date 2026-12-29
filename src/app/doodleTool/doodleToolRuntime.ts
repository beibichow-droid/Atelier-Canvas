import { getPenPressure, type DoodleInputPoint } from '../canvasDoodle';
import { createDoodleTransientStore } from './doodleTransientStore';
import { createDoodleStrokeCommit } from './doodleStrokeCommit';
import type { DoodleDraft, DoodleEvent, DoodleFrames, DoodleToolBindings } from './doodleToolTypes';

type Session = { mode: DoodleDraft['mode']; input: DoodleInputPoint[]; zoom: number; pointerId: number | null; current(): boolean };
export function createDoodleToolRuntime(read: () => DoodleToolBindings, frames: DoodleFrames) {
    const store = createDoodleTransientStore(frames);
    let session: Session | null = null, frame: number | null = null, mounted = false, epoch = 0;
    const stopFrame = () => { if (frame !== null) frames.cancel(frame); frame = null; };
    const clear = () => { stopFrame(); session = null; store.setDraft(null); };
    const cancel = () => { epoch++; clear(); store.setHud(null); };
    const snapshot = (s: Session): DoodleDraft => ({ mode: s.mode, input: s.input.slice(), points: s.input.map(({ x, y }) => ({ x, y })) });
    const accepts = (s: Session, event: DoodleEvent) => {
        if ('pointerId' in event) {
            if (s.pointerId !== null && event.pointerId !== s.pointerId) return false;
            s.pointerId = event.pointerId; return true;
        }
        return s.pointerId === null; // Ignore compatibility mouse samples/releases after pointer input.
    };
    const sample = (s: Session, event: DoodleEvent) => {
        const threshold = ('pointerType' in event && event.pointerType === 'pen' ? 0.06 : 1.25) / s.zoom;
        const coalesced = 'getCoalescedEvents' in event ? event.getCoalescedEvents() : [];
        // Some WebViews expose getCoalescedEvents but return an empty list.
        const events = coalesced.length ? coalesced : [event];
        let changed = false;
        for (const point of events) {
            const world = read().toWorld(point.clientX, point.clientY);
            if (!world) continue;
            const last = s.input[s.input.length - 1];
            if (last && Math.hypot(world.x - last.x, world.y - last.y) < threshold) continue;
            s.input.push({ ...world, pressure: getPenPressure(point) }); changed = true;
        }
        return changed;
    };
    const finish = (event?: DoodleEvent) => {
        const s = session;
        if (!s) return false;
        if (!s.current()) { cancel(); return true; }
        if (event && (event.button !== 0 || !accepts(s, event))) return true;
        // Preserve pressure from movement; pen-up's zero pressure must not add a thin artificial tail.
        if (event && !('pointerType' in event && event.pointerType === 'pen')) sample(s, event);
        const draft = snapshot(s), r = read();
        clear();
        const commit = createDoodleStrokeCommit(draft, r.brushColor, r.brushWidth, r.eraserWidth, r.generateId);
        r.setStrokes(previous => s.current() ? commit(previous) : previous);
        return true;
    };
    return {
        store, cancel, finish,
        isActive: () => session !== null,
        begin(event: DoodleEvent) {
            if (session || event.button !== 0) return false;
            const r = read(), lease = r.document.lease(), own = epoch;
            const current = () => mounted && epoch === own && lease.isCurrent() && !!read().canvasRef.current;
            if (!current() || r.activeTool !== 'doodle' || r.subTool === 'select') return false;
            const world = r.toWorld(event.clientX, event.clientY, { allowLayoutRead: true });
            if (!world) return false;
            session = { mode: r.subTool, zoom: Math.max(0.01, r.zoom()), pointerId: 'pointerId' in event ? event.pointerId : null,
                input: [{ ...world, pressure: getPenPressure(event) }], current };
            store.setDraft(snapshot(session)); return true;
        },
        move(event: DoodleEvent) {
            const s = session;
            if (!s) return;
            if (!s.current()) { cancel(); return; }
            if (!accepts(s, event)) return;
            if (!(event.buttons & 1)) { cancel(); return; }
            if (s.mode === 'eraser') store.setHud({ x: event.clientX, y: event.clientY });
            if (sample(s, event) && frame === null) frame = frames.request(() => {
                frame = null;
                if (session !== s || !s.current()) { cancel(); return; }
                store.setDraft(snapshot(s));
            });
        },
        cancelPointer(event: PointerEvent) { if (session && (session.pointerId === null || session.pointerId === event.pointerId)) cancel(); },
        reconcile() {
            const r = read();
            if (session) {
                if (!session.current() || r.activeTool !== 'doodle') cancel();
                else if (r.subTool !== session.mode) finish(); // Existing subtool switch completes the old brush mode.
            }
            if (!r.canvasRef.current || r.activeTool !== 'doodle' || r.subTool !== 'eraser') store.setHud(null);
        },
        activate() { mounted = true; },
        dispose() { mounted = false; cancel(); },
    };
}
export type DoodleToolRuntime = ReturnType<typeof createDoodleToolRuntime>;
