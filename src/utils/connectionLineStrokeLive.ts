type StrokeLiveListener = () => void;

let liveWidth: number | null = null;
let pendingWidth: number | null | undefined;
let rafId = 0;
const listeners = new Set<StrokeLiveListener>();

export function getConnectionLineStrokeLive(): number | null {
    return liveWidth;
}

export function subscribeConnectionLineStrokeLive(listener: StrokeLiveListener) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

function flushLiveWidth() {
    rafId = 0;
    if (pendingWidth === undefined) return;
    const next = pendingWidth;
    pendingWidth = undefined;
    if (liveWidth === next) return;
    liveWidth = next;
    listeners.forEach((listener) => listener());
}

export function setConnectionLineStrokeLive(width: number | null) {
    pendingWidth = width;
    if (rafId) return;
    rafId = requestAnimationFrame(flushLiveWidth);
}

export function clearConnectionLineStrokeLive() {
    if (rafId) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
        rafId = 0;
    }
    pendingWidth = undefined;
    if (liveWidth == null) return;
    liveWidth = null;
    listeners.forEach((listener) => listener());
}
