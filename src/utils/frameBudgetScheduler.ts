/**
 * 帧预算调度器（FrameBudgetScheduler）
 *
 * 目标：在不改变坐标系 / DPR / CSS zoom 的前提下，按主线程实际帧耗时
 * 动态降低非关键节点的渲染质量，缓解大项目交互卡顿。
 *
 * 设计原则（避开 6/8 已拆除的旧 1K/2K 渲染预算路径）：
 *  - 只输出一个语义化「压力等级」，由消费方决定怎么响应。
 *  - 仅在交互期（canvas-interacting / panning / zooming）采样，避免常驻 RAF
 *    把空闲态 FPS 拖低（与 usePerformanceStats 的 burst 采样思路一致）。
 *  - 小项目（节点数 < ENABLE_NODE_THRESHOLD）直通 idle，零开销。
 *  - 不写 localStorage，不持久化任何调试状态；松手后用 idle 回调归零。
 *
 * 输出：
 *  - getFrameBudgetPressure(): 'idle' | 'tight' | 'critical'
 *  - subscribeFrameBudgetPressure(cb): 订阅档位变化
 *  - startFrameBudgetScheduler() / stopFrameBudgetScheduler()
 */

import {
    subscribeCanvasPanActivity,
    subscribeCanvasZoomActivity,
    isCanvasViewInteracting,
} from './canvasDragState';
import { getDisplayFrameInterval } from './displayRefreshRate';

export type FrameBudgetPressure = 'idle' | 'tight' | 'critical';

/** 节点数或连线数低于此值视为小项目，调度器静默直通 idle */
const ENABLE_NODE_THRESHOLD = 40;
const ENABLE_CONNECTION_THRESHOLD = 60;

/** rAF measures frame intervals, including the display's normal wait between frames. */
export function classifyFrameInterval(frameMs: number, displayIntervalMs: number): FrameBudgetPressure {
    if (frameMs >= displayIntervalMs * 2.5) return 'critical';
    if (frameMs >= displayIntervalMs * 1.5) return 'tight';
    return 'idle';
}

/** 连续命中阈值的帧数：达到才升档，避免单帧抖动误判 */
const TIGHT_HIT_COUNT = 3;
const CRITICAL_HIT_COUNT = 2;

/** 升档后保持时长：未再触发也至少维持这么久，避免 medium ↔ low 抖动 */
const PRESSURE_HOLD_MS = 220;

/** 松手后多久把 pressure 回退到 idle */
const RELAX_AFTER_INTERACTION_MS = 320;

let currentPressure: FrameBudgetPressure = 'idle';
let pressureSetAt = 0;
let nodeCountHint = 0;
let connectionCountHint = 0;

function isBudgetSchedulerEnabled(): boolean {
    return nodeCountHint >= ENABLE_NODE_THRESHOLD || connectionCountHint >= ENABLE_CONNECTION_THRESHOLD;
}
let started = false;
let rafId: number | null = null;
let lastFrameTs = 0;
let tightStreak = 0;
let criticalStreak = 0;
let unsubPan: (() => void) | null = null;
let unsubZoom: (() => void) | null = null;
let relaxTimer: number | null = null;

const listeners = new Set<(p: FrameBudgetPressure) => void>();

function notify(p: FrameBudgetPressure): void {
    listeners.forEach((cb) => {
        try {
            cb(p);
        } catch (err) {
            console.error('[FrameBudget] listener error:', err);
        }
    });
}

/**
 * 交互期间只更新模块级档位，不向 React 消费者同步 notify：
 * 拖动帧里 setFramePressure → 整树重渲染是“拖动画布仍周期性卡”的来源之一。
 * 松手后由 scheduleRelax 统一冲刷一次，避免把压力档位提交打进手势帧。
 */
let pendingPressureNotify: FrameBudgetPressure | null = null;

function flushPendingPressureNotify(): void {
    if (pendingPressureNotify == null) return;
    const pending = pendingPressureNotify;
    pendingPressureNotify = null;
    if (pending !== currentPressure) return;
    notify(pending);
}

function setPressure(next: FrameBudgetPressure): void {
    if (next === currentPressure) return;
    currentPressure = next;
    pressureSetAt = performance.now();
    if (isCanvasViewInteracting()) {
        pendingPressureNotify = next;
    } else {
        pendingPressureNotify = null;
        notify(next);
    }
}

/**
 * 升档逻辑：critical 优先；同档位刷新时间戳；只有过保持期才允许降档。
 */
function applyFrameSample(frameMs: number): void {
    const pressure = classifyFrameInterval(frameMs, getDisplayFrameInterval());
    if (pressure === 'critical') {
        criticalStreak += 1;
        tightStreak += 1;
    } else if (pressure === 'tight') {
        tightStreak += 1;
        criticalStreak = 0;
    } else {
        // 健康帧：连续好帧才允许降档
        tightStreak = Math.max(0, tightStreak - 1);
        criticalStreak = Math.max(0, criticalStreak - 1);
    }

    // 升档
    if (criticalStreak >= CRITICAL_HIT_COUNT) {
        setPressure('critical');
        return;
    }
    if (tightStreak >= TIGHT_HIT_COUNT && currentPressure === 'idle') {
        setPressure('tight');
        return;
    }

    // 同档位但仍在压力中：刷新时间戳，避免被早早降档
    if (currentPressure !== 'idle' && (tightStreak > 0 || criticalStreak > 0)) {
        pressureSetAt = performance.now();
        return;
    }

    // 降档：保持期已过 + 近期无紧张帧
    const held = performance.now() - pressureSetAt;
    if (held >= PRESSURE_HOLD_MS && tightStreak === 0 && criticalStreak === 0) {
        if (currentPressure === 'critical') {
            setPressure('tight');
            pressureSetAt = performance.now();
        } else if (currentPressure === 'tight') {
            setPressure('idle');
        }
    }
}

function tick(now: number): void {
    rafId = null;
    if (!started) return;

    if (lastFrameTs > 0) {
        const dt = now - lastFrameTs;
        // 过滤异常长帧（>500ms 通常是 tab 切走再回来）
        if (dt > 0 && dt < 500) {
            applyFrameSample(dt);
        }
    }
    lastFrameTs = now;

    // 仅在交互期持续采样；空闲态停掉
    if (isCanvasViewInteracting()) {
        rafId = requestAnimationFrame(tick);
    } else {
        lastFrameTs = 0;
        scheduleRelax();
    }
}

function scheduleRelax(): void {
    if (relaxTimer != null) {
        window.clearTimeout(relaxTimer);
    }
    relaxTimer = window.setTimeout(() => {
        relaxTimer = null;
        if (!isCanvasViewInteracting()) {
            const hadPending = pendingPressureNotify != null;
            flushPendingPressureNotify();
            if (hadPending) {
                // 让 tight/critical 先实际生效一小段保持期再回落 idle，
                // 避免同一任务内两次 setState 被 React 合并成“从未降级”。
                relaxTimer = window.setTimeout(() => {
                    relaxTimer = null;
                    if (isCanvasViewInteracting()) return;
                    tightStreak = 0;
                    criticalStreak = 0;
                    pendingPressureNotify = null;
                    if (currentPressure !== 'idle') setPressure('idle');
                }, PRESSURE_HOLD_MS + 120);
                return;
            }
            tightStreak = 0;
            criticalStreak = 0;
            if (currentPressure !== 'idle') {
                setPressure('idle');
            }
        }
    }, RELAX_AFTER_INTERACTION_MS);
}

function ensureRafLoop(): void {
    if (rafId != null) return;
    if (!isBudgetSchedulerEnabled()) return;
    if (!isCanvasViewInteracting()) return;
    lastFrameTs = 0;
    rafId = requestAnimationFrame(tick);
}

function onInteractionChange(active: boolean): void {
    if (active) {
        if (relaxTimer != null) {
            window.clearTimeout(relaxTimer);
            relaxTimer = null;
        }
        ensureRafLoop();
    } else {
        // 交互结束由 tick 自然退出 RAF；这里只调度回退
        scheduleRelax();
    }
}

/** 由节点呈现层在图规模变化时调用，决定是否启用调度器 */
export function setFrameBudgetGraphSize(nodeCount: number, connectionCount = 0): void {
    nodeCountHint = nodeCount;
    connectionCountHint = connectionCount;
    if (!isBudgetSchedulerEnabled() && currentPressure !== 'idle') {
        tightStreak = 0;
        criticalStreak = 0;
        setPressure('idle');
    } else if (isBudgetSchedulerEnabled() && isCanvasViewInteracting()) {
        ensureRafLoop();
    }
}

/** 由 App.tsx 在节点数变化时调用，决定是否启用调度器 */
export function setFrameBudgetNodeCount(n: number): void {
    setFrameBudgetGraphSize(n, connectionCountHint);
}

export function getFrameBudgetPressure(): FrameBudgetPressure {
    return currentPressure;
}

export function subscribeFrameBudgetPressure(
    listener: (p: FrameBudgetPressure) => void,
): () => void {
    listeners.add(listener);
    listener(currentPressure);
    return () => {
        listeners.delete(listener);
    };
}

export function startFrameBudgetScheduler(): void {
    if (started) return;
    started = true;
    // DOM 直驱平移 skipNotify 仍需采样；这里只启停 RAF，不在起手扇出 React 更新。
    const sync = () => onInteractionChange(isCanvasViewInteracting());
    unsubPan = subscribeCanvasPanActivity(sync);
    unsubZoom = subscribeCanvasZoomActivity(sync);
}

export function stopFrameBudgetScheduler(): void {
    if (!started) return;
    started = false;
    if (unsubPan) unsubPan();
    if (unsubZoom) unsubZoom();
    unsubPan = null;
    unsubZoom = null;
    if (rafId != null) {
        cancelAnimationFrame(rafId);
        rafId = null;
    }
    if (relaxTimer != null) {
        window.clearTimeout(relaxTimer);
        relaxTimer = null;
    }
    tightStreak = 0;
    criticalStreak = 0;
    pendingPressureNotify = null;
    if (currentPressure !== 'idle') {
        setPressure('idle');
    }
}

if (typeof window !== 'undefined') {
    (window as any).__frameBudget = {
        get: getFrameBudgetPressure,
        subscribe: subscribeFrameBudgetPressure,
    };
}
