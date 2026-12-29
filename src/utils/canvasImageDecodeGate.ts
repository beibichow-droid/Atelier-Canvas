/**
 * 画布 decode/promote 全局限流：LOD 换档 + 双缓冲短时双倍解码时，避免松手后掉帧。
 * 超额排队；取消后不占并发名额。
 * 平移/缩放/拖动期间不派发新解码，交互静止后统一放行（MiniMax 媒体调度器思路）。
 */
import { isCanvasViewInteracting, subscribeCanvasInteractionSettled } from './canvasDragState';

/** 建议 2～4；默认 3 */
export const CANVAS_IMAGE_DECODE_CONCURRENCY = 3;

type GateWaiter = {
    run: () => void;
    cancelled: boolean;
};

let activeDecodeCount = 0;
const decodeWaitQueue: GateWaiter[] = [];
let isDecodePaused: () => boolean = isCanvasViewInteracting;
let settledSubscribed = false;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
/** 交互一直不结束（标志卡住）时的兜底：暂停超过此值仍放行 */
const DECODE_PAUSE_MAX_MS = 6000;
/** settled 事件漏发时的复查间隔 */
const DECODE_PAUSE_RECHECK_MS = 1500;
let pausedSince = 0;

function ensureSettledPump(): void {
    if (!settledSubscribed) {
        settledSubscribed = true;
        subscribeCanvasInteractionSettled(pumpDecodeGate);
    }
    if (retryTimer == null) {
        retryTimer = globalThis.setTimeout(() => {
            retryTimer = null;
            pumpDecodeGate();
        }, DECODE_PAUSE_RECHECK_MS);
    }
}

function shouldHoldDecodes(): boolean {
    if (!isDecodePaused()) {
        pausedSince = 0;
        return false;
    }
    const now = Date.now();
    if (pausedSince === 0) pausedSince = now;
    return now - pausedSince < DECODE_PAUSE_MAX_MS;
}

function pumpDecodeGate(): void {
    if (shouldHoldDecodes()) {
        if (decodeWaitQueue.length > 0) ensureSettledPump();
        return;
    }
    while (activeDecodeCount < CANVAS_IMAGE_DECODE_CONCURRENCY && decodeWaitQueue.length > 0) {
        const next = decodeWaitQueue.shift();
        if (!next || next.cancelled) continue;
        activeDecodeCount += 1;
        next.run();
    }
}

/**
 * 获取一个 decode/promote 槽位；超限时排队。
 * 返回 release：decode 结束（或取消）时必须调用。
 */
export function acquireCanvasImageDecodeSlot(): {
    ready: Promise<void>;
    immediate: boolean;
    release: () => void;
    cancel: () => void;
} {
    let released = false;
    let waiter: GateWaiter | null = null;
    const release = () => {
        if (released) return;
        released = true;
        if (waiter) {
            waiter.cancelled = true;
            const idx = decodeWaitQueue.indexOf(waiter);
            if (idx >= 0) decodeWaitQueue.splice(idx, 1);
            waiter = null;
            return;
        }
        activeDecodeCount = Math.max(0, activeDecodeCount - 1);
        pumpDecodeGate();
    };
    const cancel = release;

    if (activeDecodeCount < CANVAS_IMAGE_DECODE_CONCURRENCY && !shouldHoldDecodes()) {
        activeDecodeCount += 1;
        return { ready: Promise.resolve(), immediate: true, release, cancel };
    }

    let resolveReady!: () => void;
    const ready = new Promise<void>((resolve) => {
        resolveReady = resolve;
    });
    waiter = {
        cancelled: false,
        run: () => {
            waiter = null;
            resolveReady();
        },
    };
    decodeWaitQueue.push(waiter);
    if (activeDecodeCount < CANVAS_IMAGE_DECODE_CONCURRENCY) ensureSettledPump();
    return { ready, immediate: false, release, cancel };
}

/** 测试用：重置并发计数与队列 */
export function resetCanvasImageDecodeGateForTests(): void {
    activeDecodeCount = 0;
    decodeWaitQueue.length = 0;
    isDecodePaused = isCanvasViewInteracting;
    pausedSince = 0;
    if (retryTimer != null) {
        clearTimeout(retryTimer);
        retryTimer = null;
    }
}

/** 测试用：替换"是否暂停派发"判断；返回后需手动 pump */
export function setCanvasImageDecodePausedForTests(paused: () => boolean): void {
    isDecodePaused = paused;
}

/** 交互静止时外部可主动放行排队任务（测试与诊断用） */
export function pumpCanvasImageDecodeGate(): void {
    pumpDecodeGate();
}

/** 测试/诊断：当前占用与排队长度 */
export function getCanvasImageDecodeGateStats(): { active: number; queued: number } {
    return { active: activeDecodeCount, queued: decodeWaitQueue.length };
}
