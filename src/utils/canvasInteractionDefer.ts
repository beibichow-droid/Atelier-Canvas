import { isCanvasViewInteracting, subscribeCanvasInteractionSettled } from './canvasDragState';

const pendingCallbacks: Array<() => void> = [];
let settleListenerInstalled = false;

function ensureSettleListener(): void {
    if (settleListenerInstalled) return;
    settleListenerInstalled = true;
    subscribeCanvasInteractionSettled(() => {
        const batch = pendingCallbacks.splice(0, pendingCallbacks.length);
        for (const fn of batch) {
            try {
                fn();
            } catch (e) {
                console.error('[canvasInteractionDefer] deferred callback failed:', e);
            }
        }
    });
}

/** 画布交互中则排队，settle 200ms 后执行 */
export function runWhenCanvasInteractionSettled(fn: () => void): void {
    if (!isCanvasViewInteracting()) {
        fn();
        return;
    }
    ensureSettleListener();
    pendingCallbacks.push(fn);
}

/** 异步版：交互中延迟，settle 后再跑 */
export function runWhenCanvasInteractionSettledAsync<T>(fn: () => Promise<T>): Promise<T> {
    if (!isCanvasViewInteracting()) {
        return fn();
    }
    return new Promise<T>((resolve, reject) => {
        runWhenCanvasInteractionSettled(() => {
            fn().then(resolve).catch(reject);
        });
    });
}
