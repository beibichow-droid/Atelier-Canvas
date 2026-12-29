import type { ViewState } from '../../types';

/** qiaodomayi agent camera fly duration; one rAF loop, last target wins. */
export const CANVAS_AGENT_VIEWPORT_FLIGHT_MS = 600;
export const CANVAS_AGENT_VIEWPORT_COALESCE_MS = 100;

export interface CanvasAgentViewportFlightRuntime {
    getView: () => ViewState;
    start: (view: ViewState, durationMs?: number) => void;
    isInteracting: () => boolean;
    setTimer: (callback: () => void, delayMs: number) => number;
    clearTimer: (id: number) => void;
    coalesceMs?: number;
    durationMs?: number;
}

function sameView(a: ViewState, b: ViewState): boolean {
    return a.x === b.x && a.y === b.y && a.zoom === b.zoom;
}

/**
 * Coalesce Agent select_node camera jumps: N focuses in a burst → one flight.
 * User pan/zoom wins; the last target retries after the coalesce window.
 */
export function createCanvasAgentViewportFlight(runtime: CanvasAgentViewportFlightRuntime) {
    let pending: ViewState | null = null;
    let timer: number | null = null;
    const delay = runtime.coalesceMs ?? CANVAS_AGENT_VIEWPORT_COALESCE_MS;
    const duration = runtime.durationMs ?? CANVAS_AGENT_VIEWPORT_FLIGHT_MS;

    const flush = () => {
        timer = null;
        const target = pending;
        pending = null;
        if (!target) return;
        if (runtime.isInteracting()) {
            pending = target;
            timer = runtime.setTimer(flush, delay);
            return;
        }
        if (sameView(runtime.getView(), target)) return;
        runtime.start(target, duration);
    };

    return (target: ViewState) => {
        pending = target;
        if (timer !== null) return;
        timer = runtime.setTimer(flush, delay);
    };
}
