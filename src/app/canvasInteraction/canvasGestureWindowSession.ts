const RELEASE_EVENTS = ['mouseup', 'pointerup', 'pointercancel'] as const;

/** Capture-phase pointer release on window. Pan pending and live pan both need this; click-without-slop must not wait for bubble. */
export function bindWindowCaptureReleases(handler: (event: Event) => void, target: EventTarget): () => void {
    const on = (event: Event) => handler(event);
    for (const type of RELEASE_EVENTS) target.addEventListener(type, on, true);
    return () => {
        for (const type of RELEASE_EVENTS) target.removeEventListener(type, on, true);
    };
}

/**
 * Owns pan window mousemove. Capture, same as d3-zoom's `mousemove.zoom` on the view:
 * the camera transform is written before other bubble listeners. Camera writes and
 * React stay in useCanvasEvents.
 */
export function createCanvasPanWindowSession(p: { target: EventTarget; onMove: (event: MouseEvent) => void }) {
    let attached = false;
    const move = (event: Event) => p.onMove(event as MouseEvent);
    const listenOptions: AddEventListenerOptions = { capture: true, passive: true };
    return {
        attachMove() {
            if (attached) return;
            attached = true;
            p.target.addEventListener('mousemove', move, listenOptions);
        },
        detachMove() {
            if (!attached) return;
            attached = false;
            p.target.removeEventListener('mousemove', move, listenOptions);
        },
        isMoveAttached() {
            return attached;
        },
    };
}

/** Marquee follow while the pointer leaves the canvas. Move is skipped once buttons are released. */
export function createCanvasMarqueeWindowSession(p: {
    target: EventTarget;
    onMove: (event: MouseEvent) => void;
    onRelease: (event: MouseEvent) => void;
}) {
    const move = (event: Event) => {
        const e = event as MouseEvent;
        if ((e.buttons & 1) === 0) return;
        p.onMove(e);
    };
    const release = (event: Event) => p.onRelease(event as MouseEvent);
    return {
        bind() {
            p.target.addEventListener('mouseup', release, true);
            p.target.addEventListener('pointerup', release, true);
            p.target.addEventListener('mousemove', move, { passive: false });
            return () => {
                p.target.removeEventListener('mouseup', release, true);
                p.target.removeEventListener('pointerup', release, true);
                p.target.removeEventListener('mousemove', move);
            };
        },
    };
}
