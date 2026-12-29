/**
 * 任务态写入画布 React state 的统一提交策略：
 * - 画布交互中：defer 入队，交互结束 settle 后批量 flush
 * - 空闲：startTransition 降低优先级
 * - immediate：完成/失败等必须即时可见的更新（仍可在交互中执行）
 */
import type { Dispatch, SetStateAction } from 'react';
import { startTransition } from 'react';
import {
    deferCanvasReactUpdate,
    deferCanvasReactUpdateUntilIdle,
    isCanvasViewInteracting,
} from './canvasDragState';

export type CanvasStateCommitOptions = {
    /** 任务完成/失败等必须即时可见的更新 */
    immediate?: boolean;
    /** 按节点合并延迟队列；完成后可 cancelDeferredCanvasUpdatesForNode */
    nodeId?: string;
};

export function commitCanvasReactStateUpdate(fn: () => void, opts?: CanvasStateCommitOptions): void {
    // 交互中即使标了 immediate 也不得同步重挂节点壳（会与 DOM 直驱 transform 撕裂）。
    // 完成态进 untilIdle 队列，松手后再冲刷；进度类仍可走 per-node 节流队列。
    if (isCanvasViewInteracting()) {
        if (opts?.immediate || !opts?.nodeId) {
            deferCanvasReactUpdateUntilIdle(fn);
        } else {
            deferCanvasReactUpdate(fn, opts.nodeId);
        }
        return;
    }
    if (opts?.immediate) {
        fn();
        return;
    }
    startTransition(fn);
}

export function commitCanvasHistoryUpdate<T>(
    setter: Dispatch<SetStateAction<T>>,
    action: SetStateAction<T>,
    opts?: CanvasStateCommitOptions,
): void {
    commitCanvasReactStateUpdate(() => setter(action), opts);
}

export function commitCanvasNodesUpdate<T>(
    setter: Dispatch<SetStateAction<T>>,
    action: SetStateAction<T>,
    opts?: CanvasStateCommitOptions,
): void {
    commitCanvasReactStateUpdate(() => setter(action), opts);
}

/** useTaskRefresh：从 updater 源码推断 completed/failed 终态，自动 immediate */
export function mergeTerminalHistoryCommitOpts(
    action: SetStateAction<unknown>,
    opts?: CanvasStateCommitOptions,
): CanvasStateCommitOptions | undefined {
    if (opts?.immediate) return opts;
    if (typeof action !== 'function') return opts;
    const src = Function.prototype.toString.call(action);
    if (/\bstatus:\s*['"]completed['"]/.test(src) || /\bstatus:\s*['"]failed['"]/.test(src)) {
        return { ...opts, immediate: true };
    }
    return opts;
}

/** useTaskRefresh：从 updater 源码推断 isGenerating:false，自动 immediate */
export function mergeTerminalNodesCommitOpts(
    action: SetStateAction<unknown>,
    opts?: CanvasStateCommitOptions,
): CanvasStateCommitOptions | undefined {
    if (opts?.immediate) return opts;
    if (typeof action !== 'function') return opts;
    const src = Function.prototype.toString.call(action);
    if (/isGenerating:\s*false/.test(src)) {
        return { ...opts, immediate: true };
    }
    return opts;
}
