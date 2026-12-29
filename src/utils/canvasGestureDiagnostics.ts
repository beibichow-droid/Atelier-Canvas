import { isCanvasViewInteracting, subscribeCanvasViewInteracting, subscribeCanvasPanActivity,
    subscribeCanvasZoomActivity } from './canvasDragState';
import { getDisplayFrameInterval } from './displayRefreshRate';

type Phase = 'start' | 'move' | 'settle';
const newBucket = () => ({ frames: 0, frameMs: 0, worstFrameMs: 0, slowFrames: 0,
    longTasks: 0, longTaskMs: 0, events: 0, worstEventMs: 0, eventProcessingMs: 0,
    addedNodes: 0, removedNodes: 0 });
type Bucket = ReturnType<typeof newBucket>;
type Session = {
    startedAt: number;
    inputToInteractionMs: number | null;
    releasedAt: number | null;
    endedAt: number | null;
    reason: string;
    displayFrameMs: number;
    phases: Record<Phase, Bucket>;
};

// Only explicit start() installs observers/listeners. Idle diagnostics never run a RAF loop.
let enabled = false;
let session: Session | null = null;
let reports: Session[] = [];
let raf: number | null = null;
let tailTimer: ReturnType<typeof setTimeout> | null = null;
let previousFrame = 0;
let pointerDownAt: number | null = null;
let unsubscribe: (() => void) | null = null;
let mutationObserver: MutationObserver | null = null;
const observers: PerformanceObserver[] = [];
let supported: string[] = [];

function bucketAt(at: number): Bucket | null {
    if (!session || at < session.startedAt) return null;
    const phase: Phase = session.releasedAt !== null && at >= session.releasedAt
        ? 'settle' : at - session.startedAt < 100 ? 'start' : 'move';
    return session.phases[phase];
}

function recordEntries(entries: PerformanceEntry[]): void {
    for (const entry of entries) {
        const bucket = bucketAt(entry.startTime);
        if (!bucket) continue;
        if (entry.entryType === 'longtask') {
            bucket.longTasks++;
            bucket.longTaskMs += entry.duration;
        } else if (/^(pointer|mouse|touch|wheel)/.test(entry.name)) {
            const event = entry as PerformanceEventTiming;
            bucket.events++;
            // Event duration includes input/presentation delay; processing duration is recorded separately.
            bucket.worstEventMs = Math.max(bucket.worstEventMs, entry.duration);
            bucket.eventProcessingMs += Math.max(0, (event.processingEnd || 0) - (event.processingStart || 0));
        }
    }
}

function recordMutations(records: MutationRecord[]): void {
    const bucket = bucketAt(performance.now());
    if (!bucket) return;
    for (const record of records) {
        bucket.addedNodes += record.addedNodes.length;
        bucket.removedNodes += record.removedNodes.length;
    }
}

function finish(reason: string): void {
    if (raf !== null) cancelAnimationFrame(raf);
    if (tailTimer !== null) clearTimeout(tailTimer);
    raf = null;
    tailTimer = null;
    for (const observer of observers) recordEntries(observer.takeRecords());
    if (mutationObserver) recordMutations(mutationObserver.takeRecords());
    mutationObserver?.disconnect();
    mutationObserver = null;
    if (session) {
        session.endedAt = performance.now();
        session.reason = reason;
        reports.push(session);
        if (reports.length > 10) reports.shift();
        session = null;
    }
}

function tick(now: number): void {
    raf = null;
    if (!session) return;
    const elapsed = now - previousFrame;
    const bucket = bucketAt(previousFrame);
    if (bucket && elapsed > 0) {
        bucket.frames++;
        bucket.frameMs += elapsed;
        bucket.worstFrameMs = Math.max(bucket.worstFrameMs, elapsed);
        if (elapsed >= session.displayFrameMs * 1.5) bucket.slowFrames++;
    }
    previousFrame = now;
    raf = requestAnimationFrame(tick);
}

function onInteraction(active: boolean): void {
    if (!enabled || document.hidden) return;
    if (active) {
        if (session?.releasedAt === null) return;
        finish('next-gesture');
        const now = performance.now();
        const inputAt = pointerDownAt !== null && now - pointerDownAt < 500 ? pointerDownAt : null;
        pointerDownAt = null;
        session = { startedAt: inputAt ?? now, inputToInteractionMs: inputAt === null ? null : now - inputAt,
            releasedAt: null, endedAt: null, reason: '', displayFrameMs: getDisplayFrameInterval(),
            phases: { start: newBucket(), move: newBucket(), settle: newBucket() } };
        const world = document.querySelector('.canvas-world');
        if (world && typeof MutationObserver !== 'undefined') {
            mutationObserver = new MutationObserver(recordMutations);
            mutationObserver.observe(world, { childList: true, subtree: true });
        }
        previousFrame = session.startedAt;
        raf = requestAnimationFrame(tick);
    } else if (session && session.releasedAt === null) {
        if (mutationObserver) recordMutations(mutationObserver.takeRecords());
        session.releasedAt = performance.now();
        tailTimer = setTimeout(() => finish('settled'), 600);
    }
}

function onPointerDown(event: PointerEvent): void {
    if (event.target instanceof Element && event.target.closest('#canvas-bg')) pointerDownAt = performance.now();
}

function onVisibilityChange(): void {
    if (document.hidden) { finish('hidden'); pointerDownAt = null; }
    else onInteraction(isCanvasViewInteracting());
}

function start(): void {
    if (enabled || typeof document === 'undefined') return;
    enabled = true;
    reports = [];
    supported = [];
    for (const type of ['longtask', 'event']) {
        if (typeof PerformanceObserver === 'undefined' || !PerformanceObserver.supportedEntryTypes.includes(type)) continue;
        try {
            const observer = new PerformanceObserver(list => recordEntries(list.getEntries()));
            const options: PerformanceObserverInit & { durationThreshold?: number } =
                type === 'event' ? { type, durationThreshold: 24 } : { type };
            observer.observe(options);
            observers.push(observer);
            supported.push(type);
        } catch { /* Older WebViews may not support these entry types. */ }
    }
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('visibilitychange', onVisibilityChange);
    // DOM 直驱平移/触控缩放会 skipNotify；轻量 activity 订阅仍会同步发出。
    const sync = () => onInteraction(isCanvasViewInteracting());
    const cleanup = [subscribeCanvasViewInteracting(sync), subscribeCanvasPanActivity(sync), subscribeCanvasZoomActivity(sync)];
    unsubscribe = () => cleanup.forEach(off => off());
}

function stop(): void {
    if (!enabled) return;
    enabled = false;
    unsubscribe?.();
    unsubscribe = null;
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('visibilitychange', onVisibilityChange);
    finish('stopped');
    for (const observer of observers) observer.disconnect();
    observers.length = 0;
    pointerDownAt = null;
}

/** Bounded aggregate-only report: no media URLs, node contents or DOM references. */
export const canvasGestureDiagnostics = {
    start,
    stop,
    report: () => JSON.parse(JSON.stringify({ enabled, supported, reports, current: session,
        note: 'start 为起手 100ms，settle 为松手后 600ms；事件总时长不等于处理器耗时。JS 指标不能单独确定 GPU 瓶颈。' })),
};
