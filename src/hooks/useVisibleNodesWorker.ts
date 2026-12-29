/**
 * useVisibleNodesWorker - 把可见节点计算下放到 Web Worker
 *
 * 设计目标：
 * - 不替换 useVisibleNodes，仅作为大项目（节点数过阈值）下的可选加速通路
 * - 与 worker 行为对齐（双视口、白名单、自适应 overscan、缩放分档）
 * - 增量 diff 传输：只发变化的节点，避免每帧序列化全量 nodes
 * - 主线程 fallback：worker 未就绪 / 创建失败时返回 ready=false，调用方继续用同步版
 *
 * 输出与 useVisibleNodes 等价的 visibleNodeIds + nodeQualityMap。
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import type { CanvasNode } from '../types';
import type { RenderQuality } from './useViewportZones';
// 内联成 blob Worker：生产包 inlineDynamicImports 单文件下，new URL(..., import.meta.url)
// 会指向整包入口，WebView2 里模块 Worker 加载失败后可见节点计算掉回主线程。
import VisibleNodesWorker from '../workers/visibleNodesWorker.ts?worker&inline';
import {
    canvasVisibilityGeometryChanged,
    canvasVisibilityNodePayload,
    type CanvasVisibilityNodePayload,
} from '../utils/canvasVisibilityGeometry';
import { canvasNodeResistsOffscreenCull } from '../utils/canvasViewportMountPolicy';
import { isNodeGeneratingVisualActive } from '../utils/canvasNodeGeneratingVisual';
import { isCanvasGestureReleaseQuiet } from '../utils/canvasDragState';

interface ViewState { x: number; y: number; zoom: number }

interface UseVisibleNodesWorkerParams {
    nodes: CanvasNode[];
    view: ViewState;
    viewportWidth: number;
    viewportHeight: number;
    overscan: number;
    preloadMarginScreens?: number;
    forceIncludeNodeIds?: Set<string>;
    /** 节点数 >= 该阈值才启用 worker（默认 200） */
    workerThreshold?: number;
    /** 性能预设变更等：bump 后强制全量重算 */
    performanceEpoch?: number;
    /** 平移中：worker 计算频率降一档（节流），避免 ping-pong */
    isPanning?: boolean;
    /** 极小缩放阈值：随消息下发 worker，与主线程 getTinyZoomThreshold() 对齐（默认回退 0.15） */
    tinyZoomThreshold?: number;
}

interface UseVisibleNodesWorkerResult {
    /** worker 是否在用且已经返回过至少一次结果；否则调用方应回退到同步版 */
    ready: boolean;
    visibleNodeIds: Set<string>;
    nodeQualityMap: Map<string, RenderQuality>;
    isTinyZoom: boolean;
}

type NodePayload = CanvasVisibilityNodePayload;

interface DiffPayload {
    added: NodePayload[];
    updated: NodePayload[];
    removed: string[];
}

interface WorkerResultMsg {
    type: 'result';
    requestId: number;
    visibleNodeIds: string[];
    nodeQualityMap: Record<string, RenderQuality>;
    isTinyZoom: boolean;
}

const EMPTY_QUALITY = new Map<string, RenderQuality>();
const EMPTY_IDS = new Set<string>();

const toPayload = canvasVisibilityNodePayload;

/** 已提交的可见集 / 质量表与新 Worker 结果逐项相等（O(k)，k = 可见节点数）。 */
function sameVisibleResult(
    committed: { ids: Set<string>; qualityMap: Map<string, RenderQuality> },
    latest: WorkerResultMsg,
): boolean {
    const nextIds = latest.visibleNodeIds;
    if (committed.ids.size !== nextIds.length) return false;
    for (let i = 0; i < nextIds.length; i++) {
        const id = nextIds[i];
        if (!committed.ids.has(id)) return false;
        if (committed.qualityMap.get(id) !== latest.nodeQualityMap[id]) return false;
    }
    let qualityCount = 0;
    for (const _ in latest.nodeQualityMap) qualityCount += 1;
    return qualityCount === committed.qualityMap.size;
}

export function useVisibleNodesWorker({
    nodes,
    view,
    viewportWidth,
    viewportHeight,
    overscan,
    preloadMarginScreens,
    forceIncludeNodeIds,
    workerThreshold = 200,
    performanceEpoch = 0,
    isPanning = false,
    tinyZoomThreshold,
}: UseVisibleNodesWorkerParams): UseVisibleNodesWorkerResult {
    const enabled = nodes.length >= workerThreshold;

    const workerRef = useRef<Worker | null>(null);
    const workerFailedRef = useRef(false);
    const requestIdRef = useRef(0);
    const lastSnapshotRef = useRef<Map<string, NodePayload>>(new Map());
    /** 上次参与 diff 的 nodes 数组引用：引用未变（仅 view 变化）时跳过 O(N) diff 遍历 */
    const lastNodesRef = useRef<CanvasNode[] | null>(null);
    const initialSentRef = useRef(false);
    const lastEpochRef = useRef(performanceEpoch);
    const lastPostAtRef = useRef(0);
    const lastPostedKeyRef = useRef('');
    const pendingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    /** 已到达但尚未提交给 React 的最新 worker 结果（双 rAF 合帧窗口内后续结果直接覆盖） */
    const pendingResultRef = useRef<(WorkerResultMsg | null)>(null);
    /** 合帧提交 rAF 的在途 id（恒指向最新一跳） */
    const resultFlushRafRef = useRef<number | null>(null);

    const [result, setResult] = useState<{
        ids: Set<string>;
        qualityMap: Map<string, RenderQuality>;
        isTinyZoom: boolean;
        received: boolean;
    }>({ ids: EMPTY_IDS, qualityMap: EMPTY_QUALITY, isTinyZoom: false, received: false });
    const committedResultRef = useRef(result);
    committedResultRef.current = result;

    // 懒创建 worker
    useEffect(() => {
        if (!enabled || workerRef.current || workerFailedRef.current) return;
        if (typeof Worker === 'undefined') {
            workerFailedRef.current = true;
            return;
        }
        try {
            const w = new VisibleNodesWorker();
            w.onmessage = (e: MessageEvent<WorkerResultMsg>) => {
                const data = e.data;
                if (!data || data.type !== 'result') return;
                // 只接受最新请求的结果，过期请求丢弃
                if (data.requestId !== requestIdRef.current) return;
                // 【防松手掉帧】新可见集（尤其是平移松手揭示的整批新节点挂载）不立刻提交：
                // 1) 双 rAF 合帧：把提交从松手帧 / settle 样式重算帧挪到其后独占帧，期间到达的
                //    多个结果只提交最新一个（写入 DOM 的 transform 是热路径直写的，不依赖它）；
                // 2) 手势静默窗口让位：真手势（平移/缩放/节点拖动）收口后的 ~120ms 内继续按住
                //    pending，等窗口结束的下一帧再提交——新节点批量卸载/挂载落到安静帧。
                //    【与 settle 门的关键区别】不能用 isCanvasReleaseSettling() 当门：generation
                //    flush 每批都触发 beginCanvasReleaseSettle 且会被无限续期，API 批发期 settle
                //    常驻 → 可见集永久挂起 → 新节点不挂载（上一版回归根因）。gesture quiet 只在
                //    画布真收口时标记、最长 120ms 自然到期，批发期不会被误触发，提交永不冻结。
                // 3) 到安静帧后用普通优先级提交。这里不能再套 startTransition：生产任务持续
                //    回填 progress 时低优先级更新会长期饥饿；更隐蔽的是，已经通过 requestId
                //    校验的旧 transition 可能在后续视口请求之后才落地，把可见集倒退到旧视口。
                //    rAF + quiet 已经把批量挂载移出手势帧，普通提交只负责保证结果一定落地。
                pendingResultRef.current = data;
                if (resultFlushRafRef.current != null) return;
                let hops = 0;
                // 【回归修复】提交门必须有绝对期限，不能只依赖 gesture-quiet 复查：
                // 松手后自愈/收口路径（recoverReleasedPointer→forceEnd→notifyCanvasInteractionEnded
                // →markCanvasGestureReleaseQuiet）若被反复触发，quiet 窗口被无限顺延，复查循环
                // 永不退出 → pending 结果永不提交 → 可见集停在旧视口 → 拖动揭示的新区域节点
                // 永不挂载（用户实测：小地图看得到节点、主画布只能刷新恢复）。期限远大于正常
                // 让位窗口（≤120ms），只在异常续期时兜底：到期限无条件提交最新结果。
                const pendingAt = performance.now();
                const MAX_GESTURE_QUIET_HOLD_MS = 300;
                const commitLatest = () => {
                    resultFlushRafRef.current = requestAnimationFrame(() => {
                        if (hops < 1) {
                            hops += 1;
                            commitLatest();
                            return;
                        }
                        // 松手静默窗口内不提交：每帧复查，窗口结束（≤120ms 顺延上限）即提交；
                        // 异常续期超过 300ms 则强制放行，杜绝永久冻结。
                        if (isCanvasGestureReleaseQuiet() && performance.now() - pendingAt < MAX_GESTURE_QUIET_HOLD_MS) {
                            commitLatest();
                            return;
                        }
                        resultFlushRafRef.current = null;
                        const latest = pendingResultRef.current;
                        pendingResultRef.current = null;
                        // 提交前再校验一次：窗口内已有更新请求发出则丢弃本次（等更新的结果到达）
                        if (!latest || latest.requestId !== requestIdRef.current) return;
                        // red-green：Worker 重算了但结果与已提交的一致（平移中很常见）→ 保持旧引用，
                        // 不 setResult，下游节点层 memo 全部命中、零重渲染。
                        const committed = committedResultRef.current;
                        if (
                            committed.received &&
                            committed.isTinyZoom === latest.isTinyZoom &&
                            sameVisibleResult(committed, latest)
                        ) {
                            return;
                        }
                        const ids = new Set(latest.visibleNodeIds);
                        const qualityMap = new Map<string, RenderQuality>();
                        for (const id in latest.nodeQualityMap) {
                            qualityMap.set(id, latest.nodeQualityMap[id]);
                        }
                        setResult({
                            ids,
                            qualityMap,
                            isTinyZoom: latest.isTinyZoom,
                            received: true,
                        });
                    });
                };
                commitLatest();
            };
            w.onerror = (err) => {
                console.warn('[useVisibleNodesWorker] worker error, fallback to main thread', err);
                workerFailedRef.current = true;
                w.terminate();
                workerRef.current = null;
            };
            workerRef.current = w;
        } catch (err) {
            console.warn('[useVisibleNodesWorker] failed to create worker', err);
            workerFailedRef.current = true;
        }
    }, [enabled]);

    // 节点数掉到阈值以下：销毁 worker、清快照
    useEffect(() => {
        if (enabled) return;
        if (resultFlushRafRef.current != null) {
            cancelAnimationFrame(resultFlushRafRef.current);
            resultFlushRafRef.current = null;
        }
        pendingResultRef.current = null;
        const w = workerRef.current;
        if (w) {
            w.postMessage({ type: 'reset' });
            w.terminate();
            workerRef.current = null;
        }
        lastSnapshotRef.current.clear();
        lastNodesRef.current = null;
        initialSentRef.current = false;
        lastPostedKeyRef.current = '';
        if (pendingTimerRef.current) {
            clearTimeout(pendingTimerRef.current);
            pendingTimerRef.current = null;
        }
        if (result.received) {
            setResult({ ids: EMPTY_IDS, qualityMap: EMPTY_QUALITY, isTinyZoom: false, received: false });
        }
    }, [enabled, result.received]);

    // 计算并发送（全量或增量）
    useEffect(() => {
        if (!enabled) return;
        const w = workerRef.current;
        if (!w || workerFailedRef.current) return;

        const epochChanged = lastEpochRef.current !== performanceEpoch;
        lastEpochRef.current = performanceEpoch;

        // 平移中节流（约 24fps），避免 ping-pong
        const now = performance.now();
        const minInterval = isPanning ? 42 : 0;
        const elapsed = now - lastPostAtRef.current;
        const shouldDelay = minInterval > 0 && elapsed < minInterval;

        const send = () => {
            const prev = lastSnapshotRef.current;
            const arrayRefChanged = lastNodesRef.current !== nodes;
            const geometryChanged =
                !initialSentRef.current ||
                epochChanged ||
                (arrayRefChanged && canvasVisibilityGeometryChanged(prev, nodes));
            const forceIds = forceIncludeNodeIds ? Array.from(forceIncludeNodeIds) : [];
            const viewKey = [
                view.x,
                view.y,
                view.zoom,
                viewportWidth,
                viewportHeight,
                overscan,
                preloadMarginScreens ?? '',
                forceIds.slice().sort().join(','),
                isPanning ? 1 : 0,
                tinyZoomThreshold ?? '',
            ].join('|');
            // 生成进度只换 nodes 引用、几何和视口都没变：不要 bump requestId，
            // 否则 Worker 结果全被丢弃，可见集停在旧视口（屏内节点长期不挂载）。
            if (
                initialSentRef.current &&
                !epochChanged &&
                !geometryChanged &&
                viewKey === lastPostedKeyRef.current
            ) {
                lastNodesRef.current = nodes;
                return;
            }
            lastPostAtRef.current = performance.now();
            const reqId = ++requestIdRef.current;
            lastPostedKeyRef.current = viewKey;

            if (!initialSentRef.current || epochChanged) {
                // 全量：只构建一次快照，postMessage 直接复用其 values，避免二次 toPayload 分配
                const snapshot = new Map<string, NodePayload>();
                for (let i = 0; i < nodes.length; i++) {
                    const n = nodes[i];
                    snapshot.set(n.id, toPayload(n));
                }
                w.postMessage({
                    type: 'calculate',
                    requestId: reqId,
                    nodes: Array.from(snapshot.values()),
                    view,
                    viewportWidth,
                    viewportHeight,
                    overscan,
                    preloadMarginScreens,
                    forceIncludeNodeIds: forceIds,
                    isPanning,
                    tinyZoomThreshold,
                });
                lastSnapshotRef.current = snapshot;
                lastNodesRef.current = nodes;
                initialSentRef.current = true;
            } else if (!geometryChanged) {
                // 仅 view 变化（平移松手 / 缩放 settle / overscan 变更）：nodes 几何未变，空 diff 即可，
                // 免去对全部节点的 O(N) 遍历与 payload 分配。
                lastNodesRef.current = nodes;
                w.postMessage({
                    type: 'calculate-incremental',
                    requestId: reqId,
                    diff: { added: [], updated: [], removed: [] },
                    view,
                    viewportWidth,
                    viewportHeight,
                    overscan,
                    preloadMarginScreens,
                    forceIncludeNodeIds: forceIds,
                    isPanning,
                    tinyZoomThreshold,
                });
            } else {
                // 增量：单次 O(N) 遍历，仅对 added/updated 节点做 toPayload 分配，快照原地更新
                const added: NodePayload[] = [];
                const updated: NodePayload[] = [];
                const removed: string[] = [];
                const currentIds = new Set<string>();
                for (let i = 0; i < nodes.length; i++) {
                    const n = nodes[i];
                    currentIds.add(n.id);
                    const old = prev.get(n.id);
                    if (!old) {
                        added.push(toPayload(n));
                        continue;
                    }
                    // 直接字段比对（对齐 toPayload 的归一化），未变化节点零分配
                    const w = n.width ?? 260;
                    const h = n.height ?? 200;
                    const gen = !!n.isGenerating;
                    const resist = canvasNodeResistsOffscreenCull(n, isNodeGeneratingVisualActive(n.id));
                    if (
                        old.x !== n.x ||
                        old.y !== n.y ||
                        old.width !== w ||
                        old.height !== h ||
                        old.type !== n.type ||
                        old.isGenerating !== gen ||
                        Boolean(old.resistOffscreenCull) !== resist
                    ) {
                        updated.push(toPayload(n));
                    }
                }
                prev.forEach((_, id) => {
                    if (!currentIds.has(id)) removed.push(id);
                });
                for (const p of added) prev.set(p.id, p);
                for (const p of updated) prev.set(p.id, p);
                for (const id of removed) prev.delete(id);
                lastNodesRef.current = nodes;
                w.postMessage({
                    type: 'calculate-incremental',
                    requestId: reqId,
                    diff: { added, updated, removed },
                    view,
                    viewportWidth,
                    viewportHeight,
                    overscan,
                    preloadMarginScreens,
                    forceIncludeNodeIds: forceIds,
                    isPanning,
                    tinyZoomThreshold,
                });
            }
        };

        if (shouldDelay) {
            if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
            pendingTimerRef.current = setTimeout(() => {
                pendingTimerRef.current = null;
                send();
            }, minInterval - elapsed);
        } else {
            // 上一帧可能在平移节流分支中留下了一个捕获旧 nodes 的 timer。
            // 若当前帧立即发送后不取消它，旧 timer 会稍后再次写入 worker，
            // 把刚加入的 HD/文件节点从增量快照中移除，并让可见集永久落后一帧。
            if (pendingTimerRef.current) {
                clearTimeout(pendingTimerRef.current);
                pendingTimerRef.current = null;
            }
            send();
        }
    }, [
        enabled,
        nodes,
        view.x, view.y, view.zoom,
        viewportWidth, viewportHeight,
        overscan, preloadMarginScreens,
        forceIncludeNodeIds,
        performanceEpoch,
        isPanning,
        tinyZoomThreshold,
    ]);

    // 终止 worker（只在 hook 卸载时）
    useEffect(() => {
        return () => {
            if (pendingTimerRef.current) clearTimeout(pendingTimerRef.current);
            if (resultFlushRafRef.current != null) {
                cancelAnimationFrame(resultFlushRafRef.current);
                resultFlushRafRef.current = null;
            }
            pendingResultRef.current = null;
            const w = workerRef.current;
            if (w) {
                w.terminate();
                workerRef.current = null;
            }
        };
    }, []);

    return useMemo<UseVisibleNodesWorkerResult>(() => ({
        ready: enabled && !workerFailedRef.current && result.received,
        visibleNodeIds: result.ids,
        nodeQualityMap: result.qualityMap,
        isTinyZoom: result.isTinyZoom,
    }), [enabled, result]);
}

export default useVisibleNodesWorker;
