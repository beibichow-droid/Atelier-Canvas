/**
 * 密集远距：色块代理 / 微缩略图档订阅（zoom + 可见节点数）。
 *
 * 【性能】与 useOssCanvasThumbLodUrl 对齐：全画布共享单份订阅，只在档位真正变化时广播。
 * 旧实现每个可见轻壳各自 subscribeCanvasView + subscribeDenseMediaOverview，缩放热路径上是
 * O(N) 回调 + N 次 setState（绝大多数 bailout，但回调仍在跑）。现收敛为一份重算、一处广播。
 */
import { useSyncExternalStore } from 'react';
import {
    getLatestCanvasView,
    isCanvasViewInteracting,
    subscribeCanvasInteractionSettled,
    subscribeCanvasView,
    subscribeCanvasViewInteracting,
} from './canvasDragState';
import {
    shouldUseDenseMediaColorProxy,
    shouldUseDenseMediaMicroThumb,
    subscribeDenseMediaOverview,
} from './denseMediaOverview';

let denseProxyValue = false;
let denseMicroValue = false;
const denseSubscribers = new Set<() => void>();
let denseSubscriptionsReady = false;
let denseSettleTimer: ReturnType<typeof setTimeout> | null = null;

function computeDenseNow(): { proxy: boolean; micro: boolean } {
    const zoom = getLatestCanvasView().zoom;
    return {
        proxy: shouldUseDenseMediaColorProxy(zoom, undefined, denseProxyValue),
        micro: shouldUseDenseMediaMicroThumb(zoom, undefined, denseMicroValue),
    };
}

function broadcastDenseChange(): void {
    const next = computeDenseNow();
    let changed = false;
    if (next.proxy !== denseProxyValue) {
        denseProxyValue = next.proxy;
        changed = true;
    }
    if (next.micro !== denseMicroValue) {
        denseMicroValue = next.micro;
        changed = true;
    }
    if (!changed) return;
    denseSubscribers.forEach((cb) => {
        try {
            cb();
        } catch {
            /* ignore */
        }
    });
}

function ensureDenseSubscriptions(): void {
    if (denseSubscriptionsReady) return;
    denseSubscriptionsReady = true;
    const initial = computeDenseNow();
    denseProxyValue = initial.proxy;
    denseMicroValue = initial.micro;
    const sync = () => {
        // 与 useOssCanvasThumbLodUrl 对齐：拖/缩交互热路径中冻结档位切换，
        // 避免滚轮跨过 75%/80% 边界时同步触发全画布轻壳重渲染掉帧。
        if (isCanvasViewInteracting()) return;
        broadcastDenseChange();
    };
    const scheduleSettleSync = () => {
        if (denseSettleTimer != null) clearTimeout(denseSettleTimer);
        denseSettleTimer = setTimeout(() => {
            denseSettleTimer = null;
            if (!isCanvasViewInteracting()) broadcastDenseChange();
        }, 60);
    };
    subscribeCanvasView(sync);
    subscribeDenseMediaOverview(sync);
    subscribeCanvasViewInteracting((active) => {
        if (active) {
            if (denseSettleTimer != null) {
                clearTimeout(denseSettleTimer);
                denseSettleTimer = null;
            }
            return;
        }
        scheduleSettleSync();
    });
    subscribeCanvasInteractionSettled(() => {
        if (!isCanvasViewInteracting()) broadcastDenseChange();
    });
}

function subscribeDenseSnapshot(onChange: () => void): () => void {
    ensureDenseSubscriptions();
    denseSubscribers.add(onChange);
    return () => {
        denseSubscribers.delete(onChange);
    };
}

function getDenseProxySnapshot(): boolean {
    ensureDenseSubscriptions();
    return denseProxyValue;
}

function getDenseMicroSnapshot(): boolean {
    ensureDenseSubscriptions();
    return denseMicroValue;
}

/** 密集远距：色块代理档 */
export function useDenseMediaColorProxy(): boolean {
    return useSyncExternalStore(
        subscribeDenseSnapshot,
        getDenseProxySnapshot,
        getDenseProxySnapshot,
    );
}

/** 中等缩放密屏：64px 微缩略图档 */
export function useDenseMediaMicroThumb(): boolean {
    return useSyncExternalStore(
        subscribeDenseSnapshot,
        getDenseMicroSnapshot,
        getDenseMicroSnapshot,
    );
}