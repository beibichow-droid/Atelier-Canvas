import type { CanvasTextBox } from '../canvasDoodle';
import { createDrawnTextBox } from './textToolGeometry';
import { createTextToolStore } from './textToolStore';
import type { TextDraft, TextFrameServices, TextPoint, TextToolBindings } from './textToolTypes';

type Session = {
    kind: 'create' | 'drag'; tool: string; current(): boolean; origin: TextPoint; last: TextPoint;
    box?: CanvasTextBox; element?: HTMLDivElement;
};
/** High-frequency geometry stays outside React documents; only release commits durable data. */
export function createTextToolRuntime(read: () => TextToolBindings, frames: TextFrameServices) {
    const store = createTextToolStore();
    let mounted = false, revision = 0, session: Session | null = null, frame: number | null = null, pending: TextPoint | null = null;
    const stopFrame = () => { if (frame !== null) frames.cancel(frame); frame = null; pending = null; };
    const guard = () => {
        const lease = read().document.lease(), own = revision;
        return () => mounted && revision === own && lease.isCurrent() && !!read().canvasRef.current;
    };
    const restoreDrag = (s: Session) => {
        if (!s.element || !s.box) return;
        const box = read().boxes.find(item => item.id === s.box!.id) || s.box;
        s.element.style.left = box.x + 'px'; s.element.style.top = box.y + 'px';
        s.element.style.transform = ''; s.element.style.willChange = '';
    };
    const clear = () => { stopFrame(); session = null; store.setDraft(null); store.setDraggingId(null); };
    const cancel = () => { revision++; if (session) restoreDrag(session); clear(); read().skipClick.current = false; };
    const draft = (s: Session): TextDraft => ({ startX: s.origin.x, startY: s.origin.y, endX: s.last.x, endY: s.last.y });
    const apply = (client: TextPoint) => {
        const s = session;
        if (!s || !s.current()) { cancel(); return false; }
        const point = read().toWorld(client.x, client.y);
        if (!point) return false;
        s.last = point;
        if (s.kind === 'create') store.setDraft(draft(s));
        else if (s.element) {
            s.element.style.willChange = 'transform';
            s.element.style.transform = `translate3d(${point.x - s.origin.x}px, ${point.y - s.origin.y}px, 0)`;
        }
        return true;
    };
    const move = (client: TextPoint) => {
        if (!session) return;
        pending = client;
        if (frame === null) frame = frames.request(() => { frame = null; const next = pending; pending = null; if (next) apply(next); });
    };
    const begin = (kind: Session['kind'], client: TextPoint, box?: CanvasTextBox, element?: HTMLDivElement) => {
        if (session) cancel();
        else { stopFrame(); read().skipClick.current = false; }
        const r = read(), current = guard();
        if (!current() || (kind === 'create' && r.activeTool !== 'text-create')) return false;
        const origin = r.toWorld(client.x, client.y, { allowLayoutRead: true });
        if (!origin) return false;
        if (kind === 'drag') {
            box = r.boxes.find(item => item.id === box?.id);
            if (!box) return false;
        }
        session = { kind, tool: r.activeTool, current, origin, last: origin, box, element };
        if (kind === 'create') { r.setEditingId(null); store.setDraft(draft(session)); }
        else { store.setDraggingId(box!.id); r.setSelectedId(box!.id); }
        return true;
    };
    const finish = (client: TextPoint, suppressClick = false) => {
        if (!session) return false;
        stopFrame();
        if (!apply(client)) { cancel(); return true; }
        const s = session;
        if (!s || !s.current()) { cancel(); return true; }
        const r = read(), current = s.current;
        clear();
        if (s.kind === 'create') {
            const id = r.generateId(), box = createDrawnTextBox(id, draft(s), r.dark);
            r.setBoxes(previous => current() ? [...previous, box] : previous);
            r.skipClick.current = suppressClick;
            r.setEditingId(previous => current() ? id : previous);
            r.setSelectedId(previous => current() ? id : previous);
            r.setActiveTool(previous => current() ? 'select' : previous);
        } else if (s.box) {
            const x = s.box.x + s.last.x - s.origin.x, y = s.box.y + s.last.y - s.origin.y, id = s.box.id;
            if (s.element) {
                s.element.style.left = x + 'px'; s.element.style.top = y + 'px';
                s.element.style.transform = ''; s.element.style.willChange = '';
            }
            r.setBoxes(previous => {
                if (!current() || !previous.some(box => box.id === id && (box.x !== x || box.y !== y))) return previous;
                return previous.map(box => box.id === id ? { ...box, x, y } : box);
            });
        }
        return true;
    };
    return {
        store, guard, move, finish, cancel,
        isActive: () => !!session,
        isCreating: () => session?.kind === 'create',
        beginCreate: (client: TextPoint) => begin('create', client),
        beginDrag: (box: CanvasTextBox, element: HTMLDivElement, client: TextPoint) => begin('drag', client, box, element),
        reconcile() {
            if (session && (!session.current() || read().activeTool !== session.tool ||
                (session.box && !read().boxes.some(box => box.id === session!.box!.id)))) cancel();
        },
        activate() { mounted = true; },
        dispose() { mounted = false; cancel(); },
    };
}
export type TextToolRuntime = ReturnType<typeof createTextToolRuntime>;
