import type { Dispatch, SetStateAction } from 'react';
import type { ViewState } from '../../types';
import type { GenerationDocumentSession } from '../generation/generationDocumentSession';
type Ports = { document: GenerationDocumentSession; view: { current: ViewState }; setView: Dispatch<SetStateAction<ViewState>>;
    now: () => number; request: (callback: (time: number) => void) => number; cancel: (frame: number) => void };

/** One viewport animation owner shared by node and group focus; no duplicated document state. */
export function createCanvasFocusAnimation(get: () => Ports) {
    let active = false, frame: number | null = null, token = {};
    const cancel = () => { token = {}; if (frame !== null) get().cancel(frame); frame = null; };
    return {
        activate() { active = true; }, cancel,
        dispose() { active = false; cancel(); },
        start(target: ViewState, duration = 380) {
            const current = get().view.current;
            if (current.x === target.x && current.y === target.y && current.zoom === target.zoom) return;
            cancel(); const p = get(), lease = p.document.lease(), owner = token;
            const valid = () => active && token === owner && lease.isCurrent();
            if (!valid()) return;
            const from = { ...p.view.current }, to = { ...target }, start = p.now();
            const ms = Number.isFinite(duration) && duration >= 0 ? duration : 380;
            if (ms === 0) {
                p.view.current = to;
                p.setView(previous => valid() ? to : previous);
                return;
            }
            const step = (now: number) => {
                if (!valid()) return;
                frame = null;
                const raw = Math.min(1, Math.max(0, (now - start) / ms));
                const t = raw < 0.5 ? 4 * raw ** 3 : 1 - (-2 * raw + 2) ** 3 / 2;
                const next = raw === 1 ? to : { x: from.x + (to.x - from.x) * t,
                    y: from.y + (to.y - from.y) * t, zoom: from.zoom + (to.zoom - from.zoom) * t };
                p.view.current = next;
                p.setView(previous => valid() ? next : previous);
                if (raw < 1 && valid()) frame = p.request(step);
            };
            frame = p.request(step);
        },
    };
}
