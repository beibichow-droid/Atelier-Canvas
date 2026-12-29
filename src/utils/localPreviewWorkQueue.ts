import { awaitCanvasViewportGestureIdle, isCanvasBackgroundWorkPaused } from './canvasDragState';
import { GenerationResultIoGate } from './generationResultIoGate';
import { isGlobalOssUploadEnabled } from './mediaHostingOss';

type AsyncWork<T> = () => Promise<T>;

/** Cancel waiting, never an operation that has already started writing a preview. */
function waitForPreviewWindow(wait: Promise<void>, signal?: AbortSignal, timeoutMs?: number): Promise<void> {
    return new Promise((resolve, reject) => {
        signal?.throwIfAborted();
        let timer: ReturnType<typeof setTimeout> | undefined;
        const cleanup = () => {
            if (timer !== undefined) clearTimeout(timer);
            signal?.removeEventListener('abort', abort);
        };
        const done = () => { cleanup(); resolve(); };
        const fail = (error: unknown) => { cleanup(); reject(error); };
        const abort = () => fail(signal?.reason);
        signal?.addEventListener('abort', abort, { once: true });
        if (timeoutMs !== undefined) timer = setTimeout(done, timeoutMs);
        wait.then(done, fail);
    });
}

export interface LocalPreviewWorkQueueOptions {
    isEnabled?: () => boolean;
    shouldPause?: () => boolean;
    waitForGestureIdle?: () => Promise<void>;
    waitForIdleSlice?: () => Promise<void>;
    minStartGapMs?: number;
    pauseRetryMs?: number;
    maxWaitMs?: number;
}

/**
 * Wait until the current frame has painted and the browser exposes an idle slice.
 * requestIdleCallback is supported by WebView2; the rAF + timer fallback keeps old
 * runtimes from starting decode work inside the animation-frame callback itself.
 */
export function waitForLocalPreviewIdleSlice(): Promise<void> {
    return new Promise((resolve) => {
        const idleHost = globalThis as typeof globalThis & {
            requestIdleCallback?: (callback: IdleRequestCallback, options?: IdleRequestOptions) => number;
        };
        if (typeof idleHost.requestIdleCallback === 'function') {
            idleHost.requestIdleCallback(() => resolve(), { timeout: 240 });
            return;
        }
        if (typeof requestAnimationFrame === 'function') {
            requestAnimationFrame(() => setTimeout(resolve, 0));
            return;
        }
        setTimeout(resolve, 0);
    });
}

/**
 * Local-cache-only heavy preview queue.
 *
 * - One active disk/decode/encode task across image and video preview entry points.
 * - No new task starts while the canvas is panning, zooming or moving nodes.
 * - Every task gets an idle slice before it starts, and re-checks interaction after
 *   that slice in case the user began a gesture while it was waiting.
 *
 * Existing-preview lookups intentionally stay outside this queue so cache hits can
 * still paint immediately.
 */
export class LocalPreviewWorkQueue {
    private readonly isEnabled: () => boolean;
    private readonly shouldPause: () => boolean;
    private readonly waitForGestureIdle: () => Promise<void>;
    private readonly waitForIdleSlice: () => Promise<void>;
    private readonly maxWaitMs: number;
    private readonly gate: GenerationResultIoGate;

    constructor(options: LocalPreviewWorkQueueOptions = {}) {
        this.isEnabled = options.isEnabled ?? (() => !isGlobalOssUploadEnabled());
        this.shouldPause = options.shouldPause ?? isCanvasBackgroundWorkPaused;
        this.waitForGestureIdle = options.waitForGestureIdle ?? awaitCanvasViewportGestureIdle;
        this.waitForIdleSlice = options.waitForIdleSlice ?? waitForLocalPreviewIdleSlice;
        this.maxWaitMs = Math.max(0, Math.floor(options.maxWaitMs ?? 12_000));
        this.gate = new GenerationResultIoGate({
            maxConcurrent: 1,
            minStartGapMs: options.minStartGapMs ?? 36,
            pauseRetryMs: options.pauseRetryMs ?? 80,
            maxPauseMs: this.maxWaitMs,
            shouldPause: this.shouldPause,
        });
    }

    /**
     * @param priority 越大越优先。打开项目时视口内 preview 传高值，屏外传 0。
     */
    run<T>(operation: AsyncWork<T>, signal?: AbortSignal, priority = 0): Promise<T> {
        if (!this.isEnabled()) return operation();
        return this.gate.run(async () => {
            const deadline = this.maxWaitMs > 0 ? Date.now() + this.maxWaitMs : Infinity;
            for (;;) {
                signal?.throwIfAborted();
                if (this.shouldPause()) {
                    const remaining = deadline - Date.now();
                    if (remaining <= 0) break; // Retain the stuck-gesture watchdog.
                    await waitForPreviewWindow(
                        this.waitForGestureIdle(), signal,
                        Number.isFinite(remaining) ? remaining : undefined,
                    );
                    signal?.throwIfAborted();
                    if (this.shouldPause() && Date.now() >= deadline) break;
                }
                await waitForPreviewWindow(this.waitForIdleSlice(), signal);
                signal?.throwIfAborted();
                // A new drag/zoom may have begun while requestIdleCallback was pending.
                if (!this.shouldPause()) break;
            }
            return operation();
        }, signal, priority);
    }

    getStatus(): { active: number; queued: number } {
        return this.gate.getStatus();
    }
}

const localPreviewWorkQueue = new LocalPreviewWorkQueue();

function defaultRustPreviewConcurrency(): number {
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    return cores >= 8 ? 3 : 2;
}

/**
 * 纯 Rust 磁盘图片缩略图队列（不经 JS 堆解码，不阻塞主线程）。
 * 交互期仍暂停让路；空闲期允许 2~3 路并发，大幅加快本地大项目首屏出图。
 */
const localRustImagePreviewGate = new GenerationResultIoGate({
    maxConcurrent: defaultRustPreviewConcurrency(),
    minStartGapMs: 8,
    pauseRetryMs: 80,
    maxPauseMs: 12_000,
    shouldPause: isCanvasBackgroundWorkPaused,
});

export interface LocalPreviewWorkOptions {
    /** 'rust-image' 走并发更高的纯 Rust 磁盘队列；默认 'heavy' 走严格单并发队列。 */
    kind?: 'rust-image' | 'heavy';
}

export function runLocalPreviewWork<T>(
    operation: AsyncWork<T>,
    signal?: AbortSignal,
    priority = 0,
    options?: LocalPreviewWorkOptions,
): Promise<T> {
    if (options?.kind === 'rust-image') {
        if (isGlobalOssUploadEnabled()) return operation();
        return localRustImagePreviewGate.run(async () => {
            signal?.throwIfAborted();
            return operation();
        }, signal, priority);
    }
    return localPreviewWorkQueue.run(operation, signal, priority);
}

export function getLocalPreviewWorkQueueStatus(): { active: number; queued: number } {
    return localPreviewWorkQueue.getStatus();
}
