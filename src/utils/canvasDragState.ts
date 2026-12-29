/**
 * 画布拖动 / 缩放状态管理器
 * 用于在交互时暂停图片加载、避免 React 按 zoom 整树重渲染等
 */

import type { ViewState } from '../types';
import { getDefaultCanvasView } from '../config/canvas';
import { unstable_batchedUpdates } from 'react-dom';
import { CANVAS_ZOOM_VIEW_COMMIT_MS, shouldEnableCanvasGestureLite, shouldEnableCanvasPanLite } from '../app/canvasInteraction/canvasPanPolicy';
import { releaseCanvasWorldCompositor } from './viewportTransform';

function findCanvasWorldEl(): HTMLElement | null {
    if (typeof document === 'undefined') return null;
    return document.querySelector('.canvas-world');
}

let compositorHoldUntil = 0;
let compositorHoldTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleReleaseCanvasWorldCompositor(): void {
    const release = () => {
        if (isPanningRef.current || isZoomingRef.current || canvasPanPending) return;
        if (performance.now() < compositorHoldUntil) return;
        releaseCanvasWorldCompositor(findCanvasWorldEl());
    };
    if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(release);
        return;
    }
    release();
}

/** 缩放刚停时不提升整层。will-change 会把多节点栅格成一张纹理，滚轮和随后的拖动都发沉。 */
function holdCanvasWorldCompositor(ms: number): void {
    compositorHoldUntil = Math.max(compositorHoldUntil, performance.now() + Math.max(0, ms));
    if (compositorHoldTimer != null) clearTimeout(compositorHoldTimer);
    const remaining = Math.max(0, compositorHoldUntil - performance.now());
    compositorHoldTimer = setTimeout(() => {
        compositorHoldTimer = null;
        scheduleReleaseCanvasWorldCompositor();
    }, remaining + 8);
}

let isPanningRef = { current: false };
let isZoomingRef = { current: false };
/** 最近一次实际扇出给 React/外部订阅者的状态；可能与 ref 因 skipNotify 暂时不同步。 */
let lastNotifiedPanning = false;
let lastNotifiedZooming = false;
let panNotifyRaf: number | null = null;
let zoomNotifyRaf: number | null = null;
/** 点击发送后的短窗口：非紧急 React 更新走 startTransition，减轻「刚发送就拖画布」粘手 */
let generationBurstUntil = 0;
let panelInteractionCount = 0;

/** Sidebar scroll/native drag only pauses background work; it must not change canvas CSS or hit testing. */
export function beginCanvasPanelInteraction(): () => void {
    panelInteractionCount++;
    let ended = false;
    return () => {
        if (ended) return;
        ended = true;
        panelInteractionCount--;
        if (!panelInteractionCount) notifyCanvasInteractionEnded();
    };
}

export function isCanvasPanelInteracting(): boolean { return panelInteractionCount > 0; }

export function isCanvasBackgroundWorkPaused(): boolean {
    return isCanvasPanelInteracting() || isCanvasViewInteracting();
}

type InteractionListener = (active: boolean) => void;
const panListeners = new Set<InteractionListener>();
const zoomListeners = new Set<InteractionListener>();
const viewInteractingListeners = new Set<InteractionListener>();
/** skipNotify 纯 ref 平移也会同步通知的轻量订阅者（只允许清/排定时器等零 React 成本动作） */
const panActivityListeners = new Set<InteractionListener>();
/** 同上，供 zoom 的 skipNotify 路径（触摸双指缩放等）同步通知 */
const zoomActivityListeners = new Set<InteractionListener>();
function notifyViewInteractingListeners(): void {
    const active = isCanvasViewInteracting();
    viewInteractingListeners.forEach((cb) => {
        try {
            cb(active);
        } catch (e) {
            console.error('[canvasDragState] view interacting listener error:', e);
        }
    });
}

/** 起手用 skipNotify 占住引用计数后，下一帧再扇出（视频冻结 / App interacting）。 */
export function notifyCanvasViewInteracting(): void {
    notifyViewInteractingListeners();
}

/** 订阅画布是否处于平移/缩放/节点拖动等交互（与 isCanvasViewInteracting 同步） */
export function subscribeCanvasViewInteracting(listener: InteractionListener): () => void {
    viewInteractingListeners.add(listener);
    listener(isCanvasViewInteracting());
    return () => viewInteractingListeners.delete(listener);
}

type CanvasViewListener = (view: ViewState) => void;
const canvasViewListeners = new Set<CanvasViewListener>();
/** 缩放跟手：只通知网格和小窗。节点提示词不要在这一帧 setState。 */
const canvasZoomChromeListeners = new Set<CanvasViewListener>();

/**
 * 滚轮缩放跟手：记下最新 view，只推网格和小窗。
 * 不走 publishCanvasView，避免每个节点在缩放帧里 React 提交。
 */
export function publishCanvasZoomChrome(view: ViewState): ViewState {
    const next = writeLatestCanvasView(view);
    canvasZoomChromeListeners.forEach((cb) => {
        try {
            cb(next);
        } catch (e) {
            console.error('[canvasDragState] zoom-chrome listener error:', e);
        }
    });
    return next;
}

export function subscribeCanvasZoomChrome(listener: CanvasViewListener): () => void {
    canvasZoomChromeListeners.add(listener);
    return () => canvasZoomChromeListeners.delete(listener);
}

/** 纯平移帧：松手时再通知生产区等几何订阅，避免跟手帧做 SVG viewBox / 测距 */
const canvasViewPanFrameListeners = new Set<CanvasViewListener>();
/** 平移跟手：只通知导航小窗视口框。色块不重画。 */
const canvasMinimapPanListeners = new Set<CanvasViewListener>();
let latestCanvasView: ViewState = getDefaultCanvasView();

function writeLatestCanvasView(view: ViewState): ViewState {
    latestCanvasView = { x: view.x, y: view.y, zoom: view.zoom };
    return latestCanvasView;
}

/** 每帧 DOM viewport 更新后广播（供生图/视频提示词区等局部 React 刷新）
 *
 * 关键：必须同步通知。
 *  ▶ 旧实现：交互期把 fanout 推到下一帧 RAF 里执行（合并多源调用）。
 *    问题在缩放热路径：wheelHandler 在 RAF 内做了两件事
 *      1) canvas-world.style.transform = T(z_new)
 *      2) publishCanvasView(v) → 又 schedule 一个 RAF 把 listeners 推迟到下一帧
 *    这一帧画布外层已是 z_new，但提示词面板的 scale(1/z) 仍是 z_old，
 *    视觉上「面板与节点错位一帧 → 看起来像所有节点闪一下变大再回去」。
 *  ▶ 现改为同步：调用方（wheelZoom RAF / panFrame RAF / minimap）本身已经按帧节流，
 *    一帧最多两三次 publishCanvasView，listener 同步执行的开销可以忽略，
 *    换来反向补偿与外层 transform 同帧到位，闪跳消失。
 *
 * 纯平移请用 publishCanvasViewPanFrame：zoom 不变时提示词区不需要 x/y，
 * 全量 fanout 会白跑 N 个 gen 节点订阅的 early-return。 */
export function publishCanvasView(view: ViewState): void {
    const next = writeLatestCanvasView(view);
    canvasViewListeners.forEach((cb) => {
        try {
            cb(next);
        } catch (e) {
            console.error('[canvasDragState] view listener error:', e);
        }
    });
}

/** 高刷鼠标下 mousemove 可远超屏刷；合帧后只广播最新 view，避免 minimap 等任务堆积 */
let panFramePublishRaf: number | null = null;
let pendingPanFrameView: ViewState | null = null;

function flushPanFrameListeners(view: ViewState): void {
    canvasViewPanFrameListeners.forEach((cb) => {
        try {
            cb(view);
        } catch (e) {
            console.error('[canvasDragState] pan-frame view listener error:', e);
        }
    });
}

/** 纯平移帧广播：只更新 latest + pan-frame 订阅（minimap 视口框），不扇出到提示词区；按 rAF 合帧 */
export function publishCanvasViewPanFrame(view: ViewState): void {
    pendingPanFrameView = writeLatestCanvasView(view);
    if (panFramePublishRaf != null) return;
    panFramePublishRaf = requestAnimationFrame(() => {
        panFramePublishRaf = null;
        const next = pendingPanFrameView;
        pendingPanFrameView = null;
        if (!next) return;
        flushPanFrameListeners(next);
    });
}

/** 平移松手等需要立刻同步小窗时，冲刷待发送的 pan-frame */
export function flushCanvasViewPanFrame(view?: ViewState): void {
    if (panFramePublishRaf != null) {
        cancelAnimationFrame(panFramePublishRaf);
        panFramePublishRaf = null;
    }
    const next = view
        ? writeLatestCanvasView(view)
        : pendingPanFrameView ?? latestCanvasView;
    pendingPanFrameView = null;
    flushPanFrameListeners(next);
}

/**
 * 平移跟手：与画布 transform 同一帧只推导航小窗视口框。
 * 不走 pan-frame，生产区和另一套小窗的几何留到松手 flush。
 */
export function publishCanvasMinimapPan(view: ViewState): ViewState {
    const next = writeLatestCanvasView(view);
    canvasMinimapPanListeners.forEach((cb) => {
        try {
            cb(next);
        } catch (e) {
            console.error('[canvasDragState] minimap pan listener error:', e);
        }
    });
    return next;
}

/** 订阅平移跟手帧。回调里只写视口框 DOM，不要 setState，不要重算节点色块。 */
export function subscribeCanvasMinimapPan(listener: CanvasViewListener): () => void {
    canvasMinimapPanListeners.add(listener);
    return () => canvasMinimapPanListeners.delete(listener);
}

export function getLatestCanvasView(): ViewState {
    return latestCanvasView;
}

export function subscribeCanvasView(listener: CanvasViewListener): () => void {
    canvasViewListeners.add(listener);
    listener(latestCanvasView);
    return () => canvasViewListeners.delete(listener);
}

/** 订阅纯平移帧的 view（DOM 直更，勿在回调里 setState） */
export function subscribeCanvasViewPanFrame(listener: CanvasViewListener): () => void {
    canvasViewPanFrameListeners.add(listener);
    return () => canvasViewPanFrameListeners.delete(listener);
}

type DeferredFn = () => void;
const deferredReactQueue: DeferredFn[] = [];
/** 每节点仅保留最新进度提交；完成态走 deferredReactQueue，不会在此被覆盖。 */
const deferredByNodeId = new Map<string, DeferredFn>();
/** 可取消的展示更新独立存放，不能挤掉生成完成态或被进度更新覆盖。 */
const deferredMediaUpdates = new Map<symbol, DeferredFn>();

function notifyPanListeners(panning: boolean): void {
    lastNotifiedPanning = panning;
    panListeners.forEach((cb) => {
        try {
            cb(panning);
        } catch (e) {
            console.error('[canvasDragState] pan listener error:', e);
        }
    });
}

/** 同步 fanout：skipNotify 时 notifyPanListeners 不会跑，
 * 但 App 的“质量阶段升级定时器冻结”必须第一时间知道 ref 平移起手/收口。 */
function notifyPanActivity(panning: boolean): void {
    panActivityListeners.forEach((cb) => {
        try {
            cb(panning);
        } catch (e) {
            console.error('[canvasDragState] pan activity listener error:', e);
        }
    });
}

export function subscribeCanvasPanActivity(listener: InteractionListener): () => void {
    panActivityListeners.add(listener);
    listener(isPanningRef.current);
    return () => panActivityListeners.delete(listener);
}

function notifyZoomActivity(zooming: boolean): void {
    zoomActivityListeners.forEach((cb) => {
        try {
            cb(zooming);
        } catch (e) {
            console.error('[canvasDragState] zoom activity listener error:', e);
        }
    });
}

export function subscribeCanvasZoomActivity(listener: InteractionListener): () => void {
    zoomActivityListeners.add(listener);
    listener(isZoomingRef.current);
    return () => zoomActivityListeners.delete(listener);
}

/** 松手后每帧最多冲刷的 deferred / 轮询恢复条数，避免多 API 任务同帧爆发掉帧 */
const MAX_RESUME_STAGES_PER_FRAME = 2;
/** 长交互 + 多任务时防止 untilIdle 队列无界涨堆（约几十～上百闭包即可） */
const MAX_DEFERRED_REACT_QUEUE = 256;
/** 并发轮询等待手势结束的上限；超出丢弃最旧等待（松手后它们会自行下一轮 poll） */
const MAX_IDLE_WAITERS = 64;
let deferredFlushRaf: number | null = null;

function clearDeferredFlushRaf(): void {
    if (deferredFlushRaf != null) {
        cancelAnimationFrame(deferredFlushRaf);
        deferredFlushRaf = null;
    }
}

function takeDeferredFlushBatch(limit: number): DeferredFn[] {
    const batch: DeferredFn[] = [];
    while (batch.length < limit && deferredReactQueue.length > 0) {
        const fn = deferredReactQueue.shift();
        if (fn) batch.push(fn);
    }
    if (batch.length < limit && deferredByNodeId.size > 0) {
        for (const [nodeId, fn] of deferredByNodeId) {
            if (batch.length >= limit) break;
            deferredByNodeId.delete(nodeId);
            batch.push(fn);
        }
    }
    for (const [key, fn] of deferredMediaUpdates) {
        if (batch.length >= limit) break;
        deferredMediaUpdates.delete(key);
        batch.push(fn);
    }
    return batch;
}

function scheduleChunkedDeferredFlush(): void {
    if (deferredFlushRaf != null) return;
    if (typeof requestAnimationFrame !== 'function') {
        // Vitest/SSR 没有浏览器帧调度器；按相同批次语义同步排空，避免静默窗口
        // 的 setTimeout 在测试结束后抛出未处理 ReferenceError。
        while (!isCanvasBackgroundWorkPaused()) {
            const batch = takeDeferredFlushBatch(MAX_RESUME_STAGES_PER_FRAME);
            if (batch.length === 0) {
                scheduleSettledNotify();
                break;
            }
            unstable_batchedUpdates(() => {
                for (const fn of batch) {
                    try {
                        fn();
                    } catch (e) {
                        console.error('[canvasDragState] deferred flush failed:', e);
                    }
                }
            });
        }
        return;
    }
    deferredFlushRaf = requestAnimationFrame(() => {
        deferredFlushRaf = null;
        if (isCanvasBackgroundWorkPaused()) return;
        const batch = takeDeferredFlushBatch(MAX_RESUME_STAGES_PER_FRAME);
        if (batch.length === 0) {
            scheduleSettledNotify();
            return;
        }
        unstable_batchedUpdates(() => {
            for (const fn of batch) {
                try {
                    fn();
                } catch (e) {
                    console.error('[canvasDragState] deferred flush failed:', e);
                }
            }
        });
        if (deferredReactQueue.length > 0 || deferredByNodeId.size > 0 || deferredMediaUpdates.size > 0) {
            scheduleChunkedDeferredFlush();
        } else {
            scheduleSettledNotify();
        }
    });
}

/** 交互空闲后分帧冲刷积压更新（每帧最多 2 条），避免松手瞬间多任务同帧 commit */
export function flushDeferredCanvasReactUpdates(): void {
    if (isCanvasBackgroundWorkPaused()) return;
    scheduleChunkedDeferredFlush();
}

/**
 * 空画布/切换工程时丢弃尚未执行的 React 更新。
 * 与 flush 不同，这里绝不能执行闭包，否则已清空的节点可能被异步完成态重新写回。
 */
export function discardDeferredCanvasReactUpdates(): number {
    clearDeferredFlushRaf();
    const discarded = deferredReactQueue.length + deferredByNodeId.size + deferredMediaUpdates.size;
    deferredReactQueue.splice(0, deferredReactQueue.length);
    deferredByNodeId.clear();
    deferredMediaUpdates.clear();
    clearProgressFlushTimer();
    // 终态合并队列的 idle waiter 可能一并被丢弃；允许后续重新挂载调度
    void import('./generationTerminalCommitQueue')
        .then(({ resetGenerationTerminalCommitSchedule }) => {
            resetGenerationTerminalCommitSchedule();
        })
        .catch(() => {});
    return discarded;
}

/** 节点拖动/框选等结束并移除 canvas-interacting 后调用，冲刷积压的延迟 React 更新 */
export function notifyCanvasInteractionEnded(): void {
    markCanvasGestureReleaseQuiet();
    flushDeferredIfIdle();
}

/** 任务完成时丢弃该节点积压的进度类延迟更新，避免完成后又闪一次生成动画 */
export function cancelDeferredCanvasUpdatesForNode(nodeId: string): void {
    deferredByNodeId.delete(nodeId);
}

/**
 * 仅在交互完全空闲后执行（不进 per-node 进度队列）。
 * 完成态 / 尺寸回填 / 媒体替换等会重挂节点壳，若走 deferredByNodeId 会被
 * flushDeferredProgressOnly 在拖动中每 150ms 冲刷，导致 DOM transform 与 React x/y 撕裂、粘手漂移。
 */
export function deferCanvasReactUpdateUntilIdle(fn: DeferredFn): void {
    if (!isCanvasBackgroundWorkPaused()) {
        fn();
        return;
    }
    deferredReactQueue.push(fn);
    while (deferredReactQueue.length > MAX_DEFERRED_REACT_QUEUE) {
        deferredReactQueue.shift();
    }
}

/** 本地预览复用松手静默窗口和每帧 2 条预算；卸载/换图可撤销尚未显示的结果。 */
export function scheduleCanvasMediaUpdate(fn: DeferredFn): () => void {
    const key = Symbol();
    let cancelled = false;
    deferredMediaUpdates.set(key, () => { if (!cancelled) fn(); });
    flushDeferredIfIdle();
    return () => { cancelled = true; deferredMediaUpdates.delete(key); };
}

function flushDeferredIfIdle(): void {
    if (!isCanvasBackgroundWorkPaused()) {
        // 松手静默窗口：先不冲刷/唤醒，避免与「马上再拖」起手帧抢主线程；窗口结束补一次
        if (isCanvasGestureReleaseQuiet()) {
            scheduleFlushAfterQuiet();
            return;
        }
        // 先分帧唤醒卡住的轮询，再分帧冲刷 deferred，避免同帧双爆发
        wakeIdleWaitersStaged();
        flushDeferredCanvasReactUpdates();
    }
}

/** 缩放 settle 侧效应延后冲刷：若手势已接管则跳过（松手路径会再 flush） */
export function flushDeferredCanvasReactUpdatesIfIdle(): void {
    flushDeferredIfIdle();
}

const settledListeners = new Set<() => void>();
let settledTimer: ReturnType<typeof setTimeout> | null = null;

/** 缩放/拖动期间进度类 deferred 冲刷间隔（原每帧 RAF ≈60Hz，改为节流减轻 Win WebView2 CPU） */
const PROGRESS_FLUSH_THROTTLE_MS = 150;
/** 平移/缩放热路径：批量生成时再拉长，避免与 viewport transform 抢主线程 */
const PROGRESS_FLUSH_VIEWPORT_MS = 420;
let progressFlushTimerId: number | null = null;

function clearProgressFlushTimer(): void {
    if (progressFlushTimerId != null) {
        clearTimeout(progressFlushTimerId);
        progressFlushTimerId = null;
    }
}

function isNodeOrGroupDragActive(): boolean {
    if (activeNodeDragIds.size > 0 || nodeResizeActive) return true;
    if (typeof document === 'undefined') return false;
    const body = document.body;
    return (
        body.classList.contains('canvas-node-dragging') ||
        body.classList.contains('canvas-box-select-group-dragging')
    );
}

function flushDeferredProgressOnly(): boolean {
    // 节点/框选组拖期间禁止冲刷进度队列：API 回传后的 settings/content 更新
    // 若被误标进 per-node 队列，会在拖动中重挂外壳并与 DOM 直驱 transform 撕裂。
    // 同时认 body class：防止 activeNodeDragIds 被旁路清空后进度仍按 150ms 冲刷。
    if (isNodeOrGroupDragActive() || isCanvasPanelInteracting()) {
        return deferredByNodeId.size > 0;
    }
    // 视口平移/缩放：与 setCanvasPanning 注释一致，进度冲刷全部延后到松手/缩放 settle，
    // 避免 API 轮询每 420ms 触发 setNodes 与 pan RAF 抢主线程（生成中拖画布「重重弹弹」）。
    if (isPanningRef.current || isZoomingRef.current) {
        return deferredByNodeId.size > 0;
    }
    if (deferredByNodeId.size === 0) return false;
    const batch = [...deferredByNodeId.values()];
    deferredByNodeId.clear();
    if (batch.length === 0) return false;
    unstable_batchedUpdates(() => {
        for (const fn of batch) {
            try {
                fn();
            } catch (e) {
                console.error('[canvasDragState] progress flush failed:', e);
            }
        }
    });
    return true;
}

function progressFlushDelayMs(): number {
    return isPanningRef.current || isZoomingRef.current
        ? PROGRESS_FLUSH_VIEWPORT_MS
        : PROGRESS_FLUSH_THROTTLE_MS;
}

/** 交互期按需调度进度冲刷：有积压才定时 flush，无空转 RAF 链 */
function maybeScheduleProgressFlushDuringInteraction(): void {
    if (!isCanvasViewInteracting()) return;
    // 平移/缩放/节点拖期间不调度：flush 本就会 no-op，空转 150ms timer 仍抢主线程
    if (isPanningRef.current || isZoomingRef.current || isNodeOrGroupDragActive() || isCanvasPanelInteracting()) return;
    if (progressFlushTimerId != null) return;
    progressFlushTimerId = window.setTimeout(() => {
        progressFlushTimerId = null;
        if (!isCanvasViewInteracting()) return;
        flushDeferredProgressOnly();
        if (isCanvasViewInteracting() && deferredByNodeId.size > 0) {
            maybeScheduleProgressFlushDuringInteraction();
        }
    }, progressFlushDelayMs());
}

function scheduleProgressFlushDuringInteraction(): void {
    maybeScheduleProgressFlushDuringInteraction();
}

function notifyCanvasActivity(): void {
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('canvasActivity'));
    }
}

function scheduleSettledNotify(): void {
    if (settledTimer != null) {
        clearTimeout(settledTimer);
    }
    // 不绑定 window：Vitest/SSR 在异步收尾发生时可能已销毁浏览器全局，
    // 但调度器仍需安全完成或被 clearTimeout 清理。
    settledTimer = globalThis.setTimeout(() => {
        settledTimer = null;
        if (isCanvasViewInteracting()) return;
        settledListeners.forEach((cb) => {
            try {
                cb();
            } catch (e) {
                console.error('[canvasDragState] settled listener error:', e);
            }
        });
    }, 200);
}

/** 画布交互完全静止 200ms 后触发，给 settle-batched 任务用（避免拖动末尾立刻打断流畅感） */
export function subscribeCanvasInteractionSettled(listener: () => void): () => void {
    settledListeners.add(listener);
    return () => settledListeners.delete(listener);
}

/** 点击生成后的数秒内，画布 UI 更新降优先级（ComfyUI：先保证平移跟手） */
let generationBurstClearTimer: ReturnType<typeof setTimeout> | null = null;
/**
 * burst 总时长上限：连续批量生成时窗口会不断顺延，画布会长时间停在降级态
 * （隐藏连线流光 + 图片 pixelated），用户会以为画质一直没恢复。
 * 锚点只在 burst 完全结束后重置，所以这是一个「一轮批量」的上限。
 */
const MAX_GENERATION_BURST_MS = 12_000;
let generationBurstAnchorAt = 0;

export function markCanvasGenerationBurst(durationMs = 4200): void {
    const now = performance.now();
    if (!isCanvasGenerationBurst()) generationBurstAnchorAt = now;
    const cap = generationBurstAnchorAt + MAX_GENERATION_BURST_MS;
    // 多任务连续回写时取更晚截止，避免前一个 burst 提前结束；但不得越过总时长上限
    generationBurstUntil = Math.max(generationBurstUntil, Math.min(now + durationMs, cap));
    if (typeof document !== 'undefined') {
        document.body.classList.add('canvas-generation-burst');
        if (generationBurstClearTimer) clearTimeout(generationBurstClearTimer);
        const remaining = Math.max(0, generationBurstUntil - performance.now()) + 40;
        generationBurstClearTimer = setTimeout(() => {
            generationBurstClearTimer = null;
            if (!isCanvasGenerationBurst() && typeof document !== 'undefined') {
                document.body.classList.remove('canvas-generation-burst');
            }
        }, remaining);
    }
}

export function isCanvasGenerationBurst(): boolean {
    return performance.now() < generationBurstUntil;
}

/**
 * 松手静默窗口：手势收口后的一小段让位期。
 * deferred flush / 轮询唤醒 / OSS 缩略图泵 不与「马上再拖」的起手帧抢主线程；
 * 窗口内有新手势则自然由 isCanvasViewInteracting 挡住，窗口结束由定时器补一次冲刷。
 * 多次连续收口取更晚截止（顺延），避免快速连续拖拽把重活挤进起手帧。
 */
const GESTURE_RELEASE_QUIET_MS = 120;
let gestureReleaseQuietUntil = 0;
let quietFlushTimer: ReturnType<typeof setTimeout> | null = null;

/** 手势收口时武装静默窗口（可重复调用，取更晚截止） */
export function markCanvasGestureReleaseQuiet(): void {
    gestureReleaseQuietUntil = Math.max(
        gestureReleaseQuietUntil,
        performance.now() + GESTURE_RELEASE_QUIET_MS,
    );
}

/** 当前是否处于松手静默窗口 */
export function isCanvasGestureReleaseQuiet(): boolean {
    return performance.now() < gestureReleaseQuietUntil;
}

/** 静默窗口剩余 ms（订阅方用于安排窗口结束后的重试定时器） */
export function getCanvasGestureReleaseQuietRemaining(): number {
    return Math.max(0, gestureReleaseQuietUntil - performance.now());
}

/** 静默窗口结束后补一次分帧冲刷（若此时已交互则自然跳过） */
function scheduleFlushAfterQuiet(): void {
    if (quietFlushTimer != null) return;
    const remaining = getCanvasGestureReleaseQuietRemaining();
    if (remaining <= 0) return;
    quietFlushTimer = setTimeout(() => {
        quietFlushTimer = null;
        if (isCanvasViewInteracting()) return;
        // 先分帧唤醒卡住的轮询，再分帧冲刷 deferred，避免同帧双爆发
        wakeIdleWaitersStaged();
        flushDeferredCanvasReactUpdates();
    }, remaining + 8);
}

/** 引用计数：多个交互来源（平移、节点拖动、框选）同时活跃时保持 class，全部结束才移除 */
let canvasInteractingRefCount = 0;

/** 将整树降载条件单独标记，避免 :not(.canvas-node-dragging) * 在节点拖动时失效整棵 DOM。 */
export function observeCanvasInteractionSubtreeState(body: HTMLElement): () => void {
    const sync = () => {
        const effects = body.classList.contains('canvas-interacting') &&
            !body.classList.contains('canvas-node-dragging');
        const hitBlock = effects && !body.classList.contains('canvas-box-select-group-dragging');
        for (const [attribute, active] of [
            ['data-canvas-subtree-effects', effects],
            ['data-canvas-subtree-hit-block', hitBlock],
        ] as const) {
            if (body.hasAttribute(attribute) !== active) body.toggleAttribute(attribute, active);
        }
    };
    const observer = new MutationObserver(sync);
    observer.observe(body, { attributes: true, attributeFilter: ['class'] });
    sync();
    return () => {
        observer.disconnect();
        body.removeAttribute('data-canvas-subtree-effects');
        body.removeAttribute('data-canvas-subtree-hit-block');
    };
}
/**
 * 空白按下到真正超过平移阈值之间的命中挡板状态。
 * 不能再把它编码成 body class：body 是整棵画布的祖先，切一次 class 会让数千个
 * 后代重新匹配选择器。状态保存在模块内，视觉/命中只改专用 shield 自身。
 */
let canvasPanPending = false;

/**
 * 开始一次画布交互，给 body 加 canvas-interacting class（引用计数保护）
 * 对应每次 beginCanvasInteracting 必须有且仅有一次 endCanvasInteracting
 */
export function beginCanvasInteracting(options?: {
    skipBodyClass?: boolean;
    /** 只加 class / 计数，不扇出到节点 thumb 等订阅者（导航拖视口用） */
    skipNotify?: boolean;
}): void {
    const wasIdle = canvasInteractingRefCount === 0;
    canvasInteractingRefCount++;
    if (!options?.skipBodyClass && typeof document !== 'undefined') {
        document.body.classList.add('canvas-interacting');
    }
    if (wasIdle && !options?.skipNotify) notifyViewInteractingListeners();
}

/**
 * 结束一次画布交互，仅当引用计数归零时才移除 canvas-interacting class
 * 防止「平移 + 节点拖动」交叠时，一方结束把另一方的 class 提前移除
 */
export function endCanvasInteracting(): void {
    if (canvasInteractingRefCount > 0) canvasInteractingRefCount--;
    if (canvasInteractingRefCount === 0 && typeof document !== 'undefined') {
        document.body.classList.remove('canvas-interacting');
        clearProgressFlushTimer();
        notifyViewInteractingListeners();
        // 手势起手若 skipNotify 关了 zooming，App 的 isViewportZooming 可能仍为 true；
        // 交互归零时补一次 false，避免 canvas-viewport-interacting 卡住。
        if (!isZoomingRef.current) {
            notifyZoomListeners(false);
        }
        // 分帧唤醒轮询 + 冲刷 deferred（与 notifyCanvasInteractionEnded 可重复调用，内部会合帧）
        // 松手静默窗口：让位给「马上再拖」的起手帧，窗口结束再补冲刷
        markCanvasGestureReleaseQuiet();
        flushDeferredIfIdle();
    }
}

/** 强制重置引用计数并移除 class（用于异常恢复，如页面失焦后清理残留状态）
 * 默认在节点/框选组拖进行中拒绝执行：否则 Agent/缩放 settled、canvasActivity
 * 触发的 reconcile 会清掉 canvas-interacting 与 activeNodeDragIds，使 untilIdle
 * 队列在拖动中冲刷完成态 → 外壳用旧 x/y 盖 DOM → 框选拖动漂移。
 */
export function resetCanvasInteracting(options?: { force?: boolean }): void {
    if (!options?.force) {
        if (activeNodeDragIds.size > 0) return;
        if (typeof document !== 'undefined') {
            const body = document.body;
            if (
                body.classList.contains('canvas-node-dragging') ||
                body.classList.contains('canvas-box-select-group-dragging')
            ) {
                return;
            }
        }
    }
    const shouldNotifyPanIdle = options?.force && lastNotifiedPanning;
    const shouldNotifyZoomIdle = options?.force && lastNotifiedZooming;
    if (options?.force) {
        // skipNotify 路径可能已把 ref 关掉，但 React 订阅者仍停在 true。
        // 同时取消尚未执行的 true RAF，否则清理后下一帧又会把
        // canvas-viewport-interacting / canvas-panning 挂回 #canvas-bg。
        if (panNotifyRaf != null) {
            cancelAnimationFrame(panNotifyRaf);
            panNotifyRaf = null;
        }
        if (zoomNotifyRaf != null) {
            cancelAnimationFrame(zoomNotifyRaf);
            zoomNotifyRaf = null;
        }
        isPanningRef.current = false;
        isZoomingRef.current = false;
        nodeResizeActive = false;
        releaseCanvasWorldCompositor(findCanvasWorldEl());
    }
    canvasInteractingRefCount = 0;
    clearProgressFlushTimer();
    clearActiveNodeDragIds();
    releaseCanvasViewportCullFreeze();
    gestureLiteHoldUntil = 0;
    if (gestureLiteHoldTimer != null) {
        clearTimeout(gestureLiteHoldTimer);
        gestureLiteHoldTimer = null;
    }
    compositorHoldUntil = 0;
    if (compositorHoldTimer != null) {
        clearTimeout(compositorHoldTimer);
        compositorHoldTimer = null;
    }
    if (typeof document !== 'undefined') {
        document.body.classList.remove('canvas-interacting');
        setCanvasPanPending(false);
        document.body.classList.remove('canvas-pan-lite');
            if (options?.force) {
                document.body.classList.remove('canvas-node-dragging');
                document.body.classList.remove('canvas-box-select-group-dragging');
                const canvasBg =
                    typeof document.getElementById === 'function'
                        ? document.getElementById('canvas-bg')
                        : null;
                // 必须把 #canvas-bg 上所有会让节点 pointer-events:none 的 class 一并拆掉，
                // 否则小窗拖视口/组拖/缩放松手丢失后残留 class 永远清不掉（只能重启画布）。
                canvasBg?.classList.remove('canvas-node-dragging');
                canvasBg?.classList.remove('canvas-local-node-dragging');
                canvasBg?.classList.remove('canvas-box-select-group-dragging');
                canvasBg?.classList.remove('canvas-panning');
                canvasBg?.classList.remove('canvas-local-panning');
                canvasBg?.classList.remove('canvas-minimap-dragging');
                canvasBg?.classList.remove('canvas-viewport-interacting');
            }
    }
    if (shouldNotifyPanIdle) notifyPanListeners(false);
    if (shouldNotifyZoomIdle) notifyZoomListeners(false);
    notifyViewInteractingListeners();
    syncCanvasGestureLite();
}

/**
 * 空白按下待定平移：立刻关掉节点/连线 hit-test。
 * 挂在 body 上，避免 App 重写 #canvas-bg.className 冲掉。
 */
/** 平移起手瞬间的裁剪视口。生成回传等中途 setState 不得用已移动的 viewRef 重算可见集。 */
let viewportCullFreeze: ViewState | null = null;

export function freezeCanvasViewportCull(view: ViewState): void {
    if (viewportCullFreeze) return;
    viewportCullFreeze = { x: view.x, y: view.y, zoom: view.zoom };
}

export function releaseCanvasViewportCullFreeze(): void {
    viewportCullFreeze = null;
}

export function getCanvasViewportCullFreeze(): ViewState | null {
    return viewportCullFreeze;
}

/**
 * qiaodomayi zoom P0：任务遮罩降级挂在 canvas-world 的 data 属性上。
 * React 会重写 #canvas-bg.className，但不会清掉未声明的 data-*。
 */
const CANVAS_GESTURE_LITE_ATTR = 'data-gesture-lite';
const CANVAS_PAN_LITE_ATTR = 'data-pan-lite';
/**
 * 仅缩放：节点内长文本滚动区改 overflow:hidden。
 * overflow:auto 会被提升成滚动合成层并栅格化整段内容（实测 15000px 高的正文），
 * 每帧换 scale 都要按新字号重栅格，多文本节点时缩放掉到 ~25fps。
 * 平移不换 scale，不挂这个标记，避免按下/松手来回切图层。
 */
const CANVAS_ZOOM_LITE_ATTR = 'data-zoom-lite';

let programmaticViewportInterrupt: (() => void) | null = null;

export function setProgrammaticViewportInterrupt(fn: (() => void) | null): void {
    programmaticViewportInterrupt = fn;
}

export function interruptProgrammaticViewport(): void {
    programmaticViewportInterrupt?.();
}

let gestureLiteHoldUntil = 0;
let gestureLiteHoldTimer: ReturnType<typeof setTimeout> | null = null;

function isCanvasGestureLiteHeld(): boolean {
    return performance.now() < gestureLiteHoldUntil;
}

/** Keep overlay-lite on after zoom so zoom→pan does not flip the attribute off/on. */
export function holdCanvasGestureLite(ms: number): void {
    gestureLiteHoldUntil = Math.max(gestureLiteHoldUntil, performance.now() + Math.max(0, ms));
    syncCanvasGestureLite();
    if (gestureLiteHoldTimer != null) clearTimeout(gestureLiteHoldTimer);
    const remaining = Math.max(0, gestureLiteHoldUntil - performance.now());
    gestureLiteHoldTimer = setTimeout(() => {
        gestureLiteHoldTimer = null;
        syncCanvasGestureLite();
    }, remaining + 8);
}

export function syncCanvasGestureLite(): void {
    if (typeof document === 'undefined' || typeof document.querySelector !== 'function') return;
    const world = document.querySelector('.canvas-world');
    if (!world) return;
    const on = shouldEnableCanvasGestureLite({
        panning: isPanningRef.current,
        zooming: isZoomingRef.current,
        panPending: canvasPanPending,
        held: isCanvasGestureLiteHeld(),
    });
    if (on !== world.hasAttribute(CANVAS_GESTURE_LITE_ATTR)) {
        if (on) world.setAttribute(CANVAS_GESTURE_LITE_ATTR, '');
        else world.removeAttribute(CANVAS_GESTURE_LITE_ATTR);
    }
    const zoomLite = isZoomingRef.current;
    if (zoomLite !== world.hasAttribute(CANVAS_ZOOM_LITE_ATTR)) {
        if (zoomLite) world.setAttribute(CANVAS_ZOOM_LITE_ATTR, '');
        else world.removeAttribute(CANVAS_ZOOM_LITE_ATTR);
    }
    const panLite = shouldEnableCanvasPanLite({
        panning: isPanningRef.current,
        zooming: isZoomingRef.current,
    });
    if (panLite === world.hasAttribute(CANVAS_PAN_LITE_ATTR)) return;
    if (panLite) world.setAttribute(CANVAS_PAN_LITE_ATTR, '');
    else world.removeAttribute(CANVAS_PAN_LITE_ATTR);
}

export function setCanvasPanPending(enabled: boolean, view?: ViewState): void {
    canvasPanPending = enabled;
    if (enabled) {
        freezeCanvasViewportCull(view ?? latestCanvasView);
        // 按下不提 will-change。整层栅格化会把图压成一张大纹理，拖起来发沉发粘。
        // 跟手只写 translate/scale，和 React Flow 视口一样。
    } else if (!isPanningRef.current) {
        releaseCanvasViewportCullFreeze();
        scheduleReleaseCanvasWorldCompositor();
    }
    syncCanvasGestureLite();
    if (typeof document === 'undefined') return;
    const shield = document.getElementById?.('canvas-pan-hit-shield');
    shield?.classList.toggle('canvas-pan-hit-shield--active', enabled);
    // 按下待定不切手势光标；抓手只在真正开始平移时出现，避免单击/双击闪一下。
    if (!enabled) {
        setCanvasPanGrabCursor(false);
    }
    // 热更新/旧版本可能留下祖先 class；只在确实存在时清理，正常路径不再写 body attribute。
    if (document.body.classList.contains('canvas-pan-pending')) {
        document.body.classList.remove('canvas-pan-pending');
    }
}

export function isCanvasPanPending(): boolean {
    if (canvasPanPending) return true;
    if (typeof document === 'undefined') return false;
    return (
        document.body.classList.contains('canvas-pan-pending') ||
        !!document.getElementById?.('canvas-pan-hit-shield')?.classList.contains('canvas-pan-hit-shield--active')
    );
}

function isBodyCanvasInteracting(): boolean {
    return typeof document !== 'undefined' && document.body.classList.contains('canvas-interacting');
}

/**
 * 平移/缩放/节点拖动期间延迟 React 状态提交，避免与 DOM transform 争抢主线程。
 * - 带 nodeId：视为进度类，交互中可按节流冲刷（仅更新 progress 等轻量字段）
 * - 不带 nodeId：仅空闲后冲刷（完成态请用 deferCanvasReactUpdateUntilIdle）
 */
export function deferCanvasReactUpdate(fn: DeferredFn, nodeId?: string): void {
    if (!isCanvasBackgroundWorkPaused()) {
        fn();
        return;
    }
    if (nodeId) {
        // progress/settings 轮询是覆盖语义：交互期间同节点积压 N 次只需应用最后一次。
        deferredByNodeId.set(nodeId, fn);
        maybeScheduleProgressFlushDuringInteraction();
        return;
    }
    deferredReactQueue.push(fn);
    while (deferredReactQueue.length > MAX_DEFERRED_REACT_QUEUE) {
        deferredReactQueue.shift();
    }
}

export function subscribeCanvasPanning(listener: InteractionListener): () => void {
    panListeners.add(listener);
    return () => panListeners.delete(listener);
}

function notifyZoomListeners(zooming: boolean): void {
    lastNotifiedZooming = zooming;
    zoomListeners.forEach((cb) => {
        try {
            cb(zooming);
        } catch (e) {
            console.error('[canvasDragState] zoom listener error:', e);
        }
    });
}

export function subscribeCanvasZooming(listener: InteractionListener): () => void {
    zoomListeners.add(listener);
    listener(isZoomingRef.current);
    return () => zoomListeners.delete(listener);
}

export type SetCanvasPanningOptions = {
    /**
     * 只写 isPanningRef，不通知 React 订阅者。
     * 导航小窗拖视口用：class 已由 DOM 直挂，再 notify → App setState 会在拖动中整树 commit 掉帧。
     */
    skipNotify?: boolean;
};

function setCanvasPanGrabCursor(enabled: boolean): void {
    if (typeof document === 'undefined' || typeof document.getElementById !== 'function') return;
    const shield = document.getElementById('canvas-pan-hit-shield');
    shield?.classList.toggle('canvas-pan-hit-shield--grabbing', enabled);
    // 抓手只写不随世界层平移的挡板；改祖先 cursor 会让全部节点重算继承样式。
    const cursor = enabled ? 'var(--canvas-pan-grab-cursor, grabbing)' : '';
    if (enabled) {
        shield?.style?.setProperty('cursor', cursor, 'important');
    } else {
        shield?.style?.removeProperty('cursor');
    }
    // 上面的挡板在 canvas-world 内，缩小画布后盖不满视口；节点拖动挡板铺满视口，平移期由它显示抓手。
    document.getElementById('canvas-node-drag-hit-shield')?.classList.toggle(
        'canvas-node-drag-hit-shield--panning',
        enabled,
    );
}

export function setCanvasPanning(
    isPanning: boolean,
    options?: SetCanvasPanningOptions,
): void {
    // beginLiveCanvasPan 可能已先写 isPanningRef；抓手仍要按本次参数同步。
    setCanvasPanGrabCursor(isPanning);
    const was = isPanningRef.current;
    isPanningRef.current = isPanning;
    if (isPanning) {
        interruptProgrammaticViewport();
        freezeCanvasViewportCull(latestCanvasView);
    } else if (was !== isPanning) {
        releaseCanvasViewportCullFreeze();
        // 松手立刻拆命中挡板。若等下一 rAF，快速点节点会打在 shield 上，节点没反应。
        setCanvasPanPending(false);
    }
    syncCanvasGestureLite();
    if (was === isPanning) {
        return;
    }
    if (!isPanning && !isZoomingRef.current) {
        scheduleReleaseCanvasWorldCompositor();
    }
    // 无论 skipNotify：先让轻量冻结类订阅者同步知道 ref 平移状态已翻转
    notifyPanActivity(isPanning);
    if (options?.skipNotify) {
        if (panNotifyRaf != null) {
            cancelAnimationFrame(panNotifyRaf);
            panNotifyRaf = null;
        }
        if (!isPanning) {
            clearProgressFlushTimer();
            notifyCanvasActivity();
            // 松手静默窗口：deferred flush / 轮询唤醒让位给「马上再拖」的起手帧
            markCanvasGestureReleaseQuiet();
            flushDeferredIfIdle();
        }
        return;
    }
    if (isPanning) {
        // 双 rAF 再通知订阅者：
        // 第 0 帧只写 transform；第 1 帧挂 panning class；第 2 帧才 App setState / nodeRenderStage，
        // 避免「第一下拖」与整树 commit、CSS 媒体树重算撞在同一帧（无 API 任务时也会起手沉）。
        if (panNotifyRaf != null) {
            cancelAnimationFrame(panNotifyRaf);
        }
        panNotifyRaf = requestAnimationFrame(() => {
            panNotifyRaf = requestAnimationFrame(() => {
                panNotifyRaf = null;
                if (!isPanningRef.current) return;
                notifyPanListeners(true);
                notifyViewInteractingListeners();
                // 平移期不启动 per-frame 进度冲刷：与 pan 跟手争抢主线程会导致粘手；
                // 积压的 progress 在松手后由 flushDeferredIfIdle 分帧提交（每帧最多 2 条）。
            });
        });
        return;
    }
    if (panNotifyRaf != null) {
        cancelAnimationFrame(panNotifyRaf);
        panNotifyRaf = null;
    }
    clearProgressFlushTimer();
    notifyPanListeners(false);
    notifyViewInteractingListeners();
    // 平移起手若 skipNotify 关了 zooming，App 的 isViewportZooming 可能仍为 true；
    // 松手时补一次 false，避免 canvas-viewport-interacting 卡住。
    if (!isZoomingRef.current) {
        notifyZoomListeners(false);
    }
    notifyCanvasActivity();
    // 松手静默窗口：deferred flush / 轮询唤醒让位给「马上再拖」的起手帧
    markCanvasGestureReleaseQuiet();
    flushDeferredIfIdle();
}

export function getCanvasPanning(): boolean {
    return isPanningRef.current;
}

/**
 * 平移松手后 panning class 会延后一帧再摘（避免与 setView 同帧重算样式）。
 * 这段窗口里 isPanningRef 已是 false，但 #canvas-bg 仍挂 canvas-panning；
 * 若 pointermove 自愈此时强清 class，会把 2000+ 后代标脏，下一帧 gBCR 就是强制重排。
 */
let canvasPanClassRemovalPending = false;

export function markCanvasPanClassRemovalPending(): void {
    canvasPanClassRemovalPending = true;
}

export function clearCanvasPanClassRemovalPending(): void {
    canvasPanClassRemovalPending = false;
}

export function isCanvasPanClassRemovalPending(): boolean {
    return canvasPanClassRemovalPending;
}

export function getCanvasPanningRef(): { current: boolean } {
    return isPanningRef;
}

export type SetCanvasZoomingOptions = {
    /** 平移起手打断缩放：不 flush deferred（避免与 pan 首帧抢主线程） */
    skipDeferredFlush?: boolean;
    /**
     * 不通知 React 订阅者 / 不发 canvasActivity。
     * 平移打断缩放时用：否则 notifyZoomListeners(false) → App setIsViewportZooming
     * 且 canvasActivity → syncCanvasViewportFromRef 同步 setView，与 pan 起手同帧撞车。
     */
    skipNotify?: boolean;
};

export function setCanvasZooming(
    isZooming: boolean,
    options?: SetCanvasZoomingOptions,
): void {
    const was = isZoomingRef.current;
    isZoomingRef.current = isZooming;
    if (isZooming) {
        interruptProgrammaticViewport();
        // 缩放中每个 wheel 帧都会再调一次：状态没变时跳过 lite 属性同步（含 querySelector）。
        if (was) return;
        // 不提 will-change。缩放每帧都在改 scale，整层栅格化会让多节点滚轮一顿一顿。
    }
    syncCanvasGestureLite();
    if (was === isZooming) return;
    if (!isZooming && !isPanningRef.current) {
        holdCanvasWorldCompositor(CANVAS_ZOOM_VIEW_COMMIT_MS);
        holdCanvasGestureLite(CANVAS_ZOOM_VIEW_COMMIT_MS);
        scheduleReleaseCanvasWorldCompositor();
    }
    // skipNotify（触摸双指缩放等）也要让质量定时器冻结订阅者第一时间知道
    notifyZoomActivity(isZooming);
    if (isZooming) {
        // 缩放开始：首帧只改 ref，订阅者（App setIsViewportZooming）延到下一 rAF，
        // 让 wheel 的 transform 先上屏，避免 API 任务中第一下滚轮整树 commit。
        scheduleProgressFlushDuringInteraction();
        if (zoomNotifyRaf != null) {
            cancelAnimationFrame(zoomNotifyRaf);
        }
        zoomNotifyRaf = requestAnimationFrame(() => {
            zoomNotifyRaf = null;
            if (!isZoomingRef.current) return;
            notifyZoomListeners(true);
            notifyViewInteractingListeners();
        });
        return;
    }
    if (zoomNotifyRaf != null) {
        cancelAnimationFrame(zoomNotifyRaf);
        zoomNotifyRaf = null;
    }
    clearProgressFlushTimer();
    // 松手静默窗口：缩放 settle 的 flush 让位给「马上再拖」的起手帧
    // （skipDeferredFlush 的平移打断路径也标记：窗口只影响 flush/唤醒，平移中本就被交互态挡住，松手时会被更晚的标记覆盖）
    markCanvasGestureReleaseQuiet();
    if (!options?.skipNotify) {
        // 结束通知延到下一 rAF：与 commitViewToReact 的 startTransition(setView) 错开，
        // 避免「关 zooming → App 整树 commit」与「setView」同帧叠加重。
        // 若下一帧已在平移，由 setCanvasPanning(false) 补 notifyZoomListeners(false)。
        if (zoomNotifyRaf != null) {
            cancelAnimationFrame(zoomNotifyRaf);
        }
        zoomNotifyRaf = requestAnimationFrame(() => {
            zoomNotifyRaf = null;
            if (isZoomingRef.current || isPanningRef.current) return;
            notifyZoomListeners(false);
            notifyViewInteractingListeners();
        });
        // 刻意不发 canvasActivity：App 会 syncCanvasViewportFromRef 同步 setView，
        // 与 commitViewToReact 的 startTransition(setView) 双重提交，缩放结束/起手拖更重。
        // 视口对齐交给 commitViewToReact / pan mouseup / canvasViewportSettled。
    }
    // 平移起手打断缩放 settle 时跳过 flush，避免与 pan 首帧抢主线程
    if (!options?.skipDeferredFlush) {
        flushDeferredIfIdle();
    }
}

export function getCanvasZooming(): boolean {
    return isZoomingRef.current;
}

let stackDragging = false;

/** 叠卡拖动：连线走 DOM 直写，React path effect 不得用旧坐标覆盖。 */
export function setCanvasStackDragging(active: boolean): void {
    stackDragging = active;
}

export function getCanvasStackDragging(): boolean {
    return stackDragging;
}

export function getCanvasZoomingRef(): { current: boolean } {
    return isZoomingRef;
}

/** 画布正在平移、滚轮缩放或节点/框选拖动（DOM transform 已更新，React state 可能滞后） */
export function isCanvasViewInteracting(): boolean {
    // 本地缓存轻交互会用 skipBodyClass，节点拖动时 body 上没有
    // canvas-interacting；引用计数才是所有 begin/end 路径的权威状态。
    // 若只看 body class，API 轮询会误判为空闲并在拖动中提交 React 更新，
    // 造成节点已经降到 Low 质量仍明显掉帧。
    return (
        isPanningRef.current ||
        isZoomingRef.current ||
        canvasPanPending ||
        canvasInteractingRefCount > 0 ||
        isBodyCanvasInteracting()
    );
}

/**
 * 多 API 轮询是否应让出主线程：平移 / 缩放 / 节点与框选拖动。
 * 覆盖读取响应、JSON.parse、写回 state 等重活。
 */
function isHeavyPollGestureActive(): boolean {
    return (
        isCanvasBackgroundWorkPaused() ||
        isNodeOrGroupDragActive()
    );
}

type IdleWaiter = { resolve: () => void };
/** 统一等待队列：由交互结束事件唤醒，定时器仅用于异常保险。 */
const idleWaiters: IdleWaiter[] = [];
let idleWaitTimer: number | null = null;
let idleWakeRaf: number | null = null;
const IDLE_WAIT_SAFETY_CHECK_MS = 500;

function clearIdleWaitTimer(): void {
    if (idleWaitTimer != null) {
        clearTimeout(idleWaitTimer);
        idleWaitTimer = null;
    }
}

function scheduleIdleWaitSafetyCheck(): void {
    if (idleWaitTimer != null) return;
    if (typeof window === 'undefined') return;
    idleWaitTimer = window.setTimeout(() => {
        idleWaitTimer = null;
        if (isHeavyPollGestureActive()) {
            // Normal recovery is event-driven. Re-arm slowly only for missed pointer-up,
            // window blur or third-party interaction paths that fail to send an end signal.
            scheduleIdleWaitSafetyCheck();
            return;
        }
        wakeIdleWaitersStaged();
    }, IDLE_WAIT_SAFETY_CHECK_MS);
}

/** 手势结束后每帧最多唤醒 2 个等待中的轮询阶段，避免松手掉帧 */
function wakeIdleWaitersStaged(): void {
    if (idleWaiters.length === 0) return;
    // 松手静默窗口：唤醒也延后，避免 API 轮询重活与「马上再拖」起手帧抢主线程（窗口结束补一次）
    if (isCanvasGestureReleaseQuiet()) {
        scheduleFlushAfterQuiet();
        return;
    }
    if (idleWakeRaf != null) return;
    if (typeof window === 'undefined') {
        while (idleWaiters.length > 0) {
            idleWaiters.shift()?.resolve();
        }
        return;
    }
    const pump = () => {
        idleWakeRaf = null;
        if (isHeavyPollGestureActive()) {
            scheduleIdleWaitSafetyCheck();
            return;
        }
        let n = 0;
        while (n < MAX_RESUME_STAGES_PER_FRAME && idleWaiters.length > 0) {
            const waiter = idleWaiters.shift();
            n += 1;
            try {
                waiter?.resolve();
            } catch (e) {
                console.error('[canvasDragState] idle waiter resolve failed:', e);
            }
        }
        if (idleWaiters.length > 0) {
            idleWakeRaf = requestAnimationFrame(pump);
        } else {
            clearIdleWaitTimer();
        }
    };
    idleWakeRaf = requestAnimationFrame(pump);
}

/**
 * 轮询 / 网络回调进入重活前：若正在平移、缩放或拖节点，先让出主线程直到手势结束。
 * 正常由交互结束事件立即唤醒；500ms 低频检查只做异常保险。
 * 松手后按每帧最多 2 个分帧唤醒。
 */
export function awaitCanvasViewportGestureIdle(_pollMs = IDLE_WAIT_SAFETY_CHECK_MS): Promise<void> {
    if (!isHeavyPollGestureActive()) return Promise.resolve();
    return new Promise((resolve) => {
        // 超出软上限时合并到队尾前一个：同帧多任务共用一次唤醒，避免 waiter 无界涨
        if (idleWaiters.length >= MAX_IDLE_WAITERS) {
            const last = idleWaiters[idleWaiters.length - 1];
            const prev = last.resolve;
            last.resolve = () => {
                try {
                    prev();
                } catch {
                    /* ignore */
                }
                resolve();
            };
            scheduleIdleWaitSafetyCheck();
            return;
        }
        idleWaiters.push({ resolve });
        scheduleIdleWaitSafetyCheck();
    });
}

/** 节点/框选/分组拖动（不含平移、滚轮缩放）— 多线汇入目标时交互期才降级直线 */
export function isCanvasNodeMovementActive(): boolean {
    return (activeNodeDragIds.size > 0 || isBodyCanvasInteracting()) &&
        !isPanningRef.current && !isZoomingRef.current;
}

/** 当前帧正在拖动的节点 id（用于限制连线 DOM 刷新范围） */
let activeNodeDragIds = new Set<string>();

/**
 * 节点 8 向缩放：和拖动一样只 DOM 直驱。进度类 deferred 也要挡住，
 * 否则多 API 任务每 150ms setNodes → App 整树（含表格全部单元格）重渲染。
 * 不写 activeNodeDragIds：那会挂节点拖动挡板并改连线刷新范围。
 */
let nodeResizeActive = false;

export function isCanvasNodeResizeActive(): boolean {
    return nodeResizeActive;
}

export function setCanvasNodeResizeActive(active: boolean): void {
    nodeResizeActive = active;
    if (!active && !isHeavyPollGestureActive()) {
        wakeIdleWaitersStaged();
    }
}

/** 拖动/缩放/平移期间流式文本的最小落盘间隔；空闲时仍按每帧打字机效果 */
const CANVAS_INTERACTING_STREAM_FLUSH_MS = 200;

/** 流式输出帧是否应顺延：交互中且距上次写入不足间隔 */
export function shouldDeferCanvasStreamingFrame(lastFlushAt: number): boolean {
    return (
        isCanvasViewInteracting() &&
        performance.now() - lastFlushAt < CANVAS_INTERACTING_STREAM_FLUSH_MS
    );
}

export function setActiveNodeDragIds(ids: Iterable<string>): void {
    activeNodeDragIds = new Set(ids);
    syncNodeDragHitShield();
}

export function clearActiveNodeDragIds(): void {
    activeNodeDragIds = new Set();
    syncNodeDragHitShield();
    if (!isHeavyPollGestureActive()) {
        wakeIdleWaitersStaged();
    }
}

/** 拖动命中只改一块屏幕层，避免 pointer-events 的继承让所有节点后代重算。 */
function syncNodeDragHitShield(): void {
    if (typeof document === 'undefined') return;
    document.getElementById?.('canvas-node-drag-hit-shield')?.classList.toggle(
        'canvas-node-drag-hit-shield--active', activeNodeDragIds.size > 0,
    );
}

export function getActiveNodeDragIds(): ReadonlySet<string> {
    return activeNodeDragIds;
}

/** 内存审计：交互延迟队列与轮询等待队列的体积 */
export function getDeferredQueueAudit(): {
    deferredReactQueue: number;
    deferredByNodeId: number;
    idleWaiters: number;
} {
    return {
        deferredReactQueue: deferredReactQueue.length,
        deferredByNodeId: deferredByNodeId.size,
        idleWaiters: idleWaiters.length,
    };
}
