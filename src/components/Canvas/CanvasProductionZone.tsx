import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Bookmark, Check, ChevronDown, GitCompare, LayoutDashboard, Loader2, MessageSquare, Pause, Play, ShieldAlert, Sparkles, Undo2, X } from 'lucide-react';
import type { CanvasNode, Connection, ViewState } from '../../types';
import { productionRunMaxConcurrentJobs, productionRunProgress } from '../../utils/productionRun';
import { completeActiveProductionRun, dismissProductionRun, useActiveProductionRun } from '../../stores/productionRunStore';
import { openChatPanel } from '../../utils/chatPanelOpenStore';
import { hasProductionRunUndo } from '../../utils/productionRunUndo';
import {
    resolveProductionDiffPreview,
    useProductionDiffPreview,
    type ProductionDiffOperation,
} from '../../stores/productionDiffPreviewStore';
import { CanvasProductionPermissionPopover } from './CanvasProductionPermissionPopover';
import { openProductionRecipePanel } from '../../stores/productionRecipePanelOpenStore';
import { openProductionCenter } from '../../stores/productionCenterStore';
import { saveProductionRecipeFromRun } from '../../stores/productionRecipeStore';
import { useProductionQueueOccupancy } from '../../stores/productionJobQueueStore';
import {
    getLatestCanvasView,
    isCanvasViewInteracting,
    subscribeCanvasView,
    subscribeCanvasViewInteracting,
    subscribeCanvasViewPanFrame,
} from '../../utils/canvasDragState';
import { getCanvasNodeDragLivePosition } from '../../utils/canvasNodeDragLive';
import {
    isCanvasWindowResizing,
    noteCanvasWindowResize,
    subscribeCanvasWindowResizeRelease,
} from '../../utils/canvasWindowResize';
import {
    computeProductionZoneScreenBounds,
    stabilizeProductionZoneScreenValue,
    shouldRenderProductionZoneOverlay,
    type ProductionZoneBounds,
} from '../../utils/canvasProductionZoneGeometry';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type CanvasProductionZoneProps = {
    nodes: CanvasNode[];
    connections?: Connection[];
    view: ViewState;
    canvasContainerRef: React.RefObject<HTMLDivElement>;
    isDark: boolean;
    hidden?: boolean;
    projectId?: string | null;
    /** React 交互态兜底；DOM 直驱拖动主要由 canvasDragState 订阅。 */
    interactionActive?: boolean;
};

const STATUS_LABEL = {
    queued: '排队中',
    planning: '分析与规划',
    waiting_approval: '等待批准',
    running: '生产中',
    waiting_generation: '等待生成',
    reviewing: '质量检查',
    paused: '已暂停',
    completed: '已完成',
    failed: '执行失败',
} as const;

const PRODUCTION_NODE_SELECTOR = '.node-wrapper[data-node-id]';
/** 虚线框相对节点包围盒的外扩，需与 boundary 的 translate/尺寸保持一致。 */
const PRODUCTION_ZONE_INSET_PX = 12;

/** 生产条贴在虚线顶边上，而不是再往上浮一层。 */
function productionZoneBarScreenTop(boundsTop: number | undefined): number {
    return Math.max(12, (boundsTop ?? 88) - PRODUCTION_ZONE_INSET_PX);
}

function indexProductionNodeElements(
    container: HTMLDivElement,
    cache: Map<string, HTMLElement>,
): void {
    cache.clear();
    for (const element of container.querySelectorAll<HTMLElement>(PRODUCTION_NODE_SELECTOR)) {
        const id = String(element.dataset.nodeId || '').trim();
        if (id) cache.set(id, element);
    }
}

function updateProductionNodeElementCache(
    cache: Map<string, HTMLElement>,
    root: Node,
    added: boolean,
): void {
    if (!(root instanceof Element)) return;
    const elements = [
        ...(root.matches(PRODUCTION_NODE_SELECTOR) ? [root as HTMLElement] : []),
        ...root.querySelectorAll<HTMLElement>(PRODUCTION_NODE_SELECTOR),
    ];
    for (const element of elements) {
        const id = String(element.dataset.nodeId || '').trim();
        if (!id) continue;
        if (added) cache.set(id, element);
        else if (cache.get(id) === element) cache.delete(id);
    }
}

function getLiveNodeRect(
    container: HTMLDivElement | null,
    cache: Map<string, HTMLElement>,
    nodeId?: string,
): DOMRect | null {
    if (!container || !nodeId) return null;
    const cached = cache.get(nodeId);
    if (cached?.isConnected && container.contains(cached)) return cached.getBoundingClientRect();
    if (cached) cache.delete(nodeId);
    const escapedId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
        ? CSS.escape(nodeId)
        : nodeId.replace(/["\\]/g, '\\$&');
    const element = container.querySelector<HTMLElement>(`.node-wrapper[data-node-id="${escapedId}"]`);
    if (!element) return null;
    cache.set(nodeId, element);
    return element.getBoundingClientRect();
}

function CanvasProductionZoneImpl({
    nodes,
    connections = [],
    view,
    canvasContainerRef,
    isDark,
    hidden = false,
    projectId = null,
    interactionActive = false,
}: CanvasProductionZoneProps) {
    useUiLanguage();
    const run = useActiveProductionRun();
    const pendingPreview = useProductionDiffPreview();
    const occupancy = useProductionQueueOccupancy(run?.id);
    const [expanded, setExpanded] = useState(false);
    const boundaryRef = useRef<HTMLDivElement>(null);
    const barRef = useRef<HTMLElement>(null);
    const lastGeometryRef = useRef('');
    const containerRectRef = useRef<{ left: number; top: number } | null>(null);
    const nodesRef = useRef(nodes);
    const nodeById = useMemo(() => new Map(nodes.map((node) => [node.id, node])), [nodes]);
    const nodeByIdRef = useRef(nodeById);
    const nodeElementCacheRef = useRef<Map<string, HTMLElement>>(new Map());
    const viewRef = useRef(view);
    const zoneNodeIdsRef = useRef<Set<string>>(new Set());
    const syncGeometryRef = useRef<(nextView?: ViewState) => void>(() => undefined);
    // 【防拖动掉帧】渲染体不再无条件 getBoundingClientRect：该组件常驻 overlay 树、
    // 无 run 时也会随父级渲染触发强制同步布局（拖动画布每帧一次 ≈ 46ms 卡顿）。
    // 只有存在生产 run 时（真正需要屏幕几何定位 overlay）才读取布局，且结果仅用于计算 bounds。
    const activeRect = run ? (containerRectRef.current ?? canvasContainerRef.current?.getBoundingClientRect() ?? null) : null;
    const affectedNodeIds = useMemo(
        () => new Set(run?.changeSets.flatMap((change) => change.nodeIds) ?? []),
        [run?.changeSets],
    );
    const zoneNodeIds = useMemo(() => {
        const ids = new Set(run?.scope.nodeIds ?? []);
        for (const id of affectedNodeIds) ids.add(id);
        for (const task of run?.tasks ?? []) {
            for (const id of task.nodeIds ?? []) ids.add(id);
        }
        return ids;
    }, [run?.scope.nodeIds, run?.tasks, affectedNodeIds]);
    const zoneNodeKey = useMemo(() => [...zoneNodeIds].sort().join('\u0001'), [zoneNodeIds]);
    nodesRef.current = nodes;
    nodeByIdRef.current = nodeById;
    viewRef.current = view;
    zoneNodeIdsRef.current = zoneNodeIds;
    const liveView = isCanvasViewInteracting() || interactionActive ? getLatestCanvasView() : view;
    const bounds = run
        ? computeProductionZoneScreenBounds({
            containerRect: activeRect,
            view: liveView,
            nodes,
            nodeById,
            nodeIds: zoneNodeIds,
            livePosition: getCanvasNodeDragLivePosition,
        })
        : null;
    const matchedNodeCount = useMemo(
        () => nodes.reduce((count, node) => count + (zoneNodeIds.has(node.id) ? 1 : 0), 0),
        [nodes, zoneNodeIds],
    );
    const showOverlay = Boolean(run) && shouldRenderProductionZoneOverlay({
        projectId,
        runProjectId: run?.projectId,
        nodeCount: nodes.length,
        matchedNodeCount,
    });
    const preview = pendingPreview?.runId === run?.id ? pendingPreview : null;
    const previewCreates = preview?.operations.filter((operation) => operation.kind === 'create') ?? [];
    const previewMarks = preview?.operations.filter((operation) =>
        (operation.kind === 'update' || operation.kind === 'delete' || operation.kind === 'run') && operation.nodeId) ?? [];
    const previewConnections = preview?.operations.filter((operation) => operation.kind === 'connect') ?? [];

    const ghostLayouts = useMemo(() => {
        if (!preview || previewCreates.length === 0) return [];
        const containerRect = canvasContainerRef.current?.getBoundingClientRect() ?? null;
        const zoom = view.zoom > 0 ? view.zoom : 1;
        const screenWidth = typeof window === 'undefined' ? 1200 : window.innerWidth;
        const screenHeight = typeof window === 'undefined' ? 800 : window.innerHeight;
        const fallbackLeft = bounds
            ? (bounds.left + bounds.width + 204 < screenWidth
                ? bounds.left + bounds.width + 24
                : bounds.left + 24)
            : screenWidth / 2 - 90;
        const fallbackTop = bounds ? bounds.top + 64 : 150;
        return previewCreates.slice(0, 6).map((operation, index) => {
            const hasWorldPosition = containerRect && operation.x != null && operation.y != null;
            const width = Math.max(104, Math.min(220, (operation.width ?? 180) * (hasWorldPosition ? zoom : 1)));
            const height = Math.max(74, Math.min(160, (operation.height ?? 118) * (hasWorldPosition ? zoom : 1)));
            const column = index % 2;
            const row = Math.floor(index / 2);
            const rawLeft = hasWorldPosition
                ? containerRect.left + view.x + operation.x! * zoom
                : fallbackLeft + column * 120;
            const rawTop = hasWorldPosition
                ? containerRect.top + view.y + operation.y! * zoom
                : fallbackTop + row * 92;
            return {
                operation,
                left: Math.max(12, Math.min(screenWidth - width - 12, rawLeft)),
                top: Math.max(64, Math.min(screenHeight - height - 12, rawTop)),
                width,
                height,
            };
        });
    }, [bounds, canvasContainerRef, preview, previewCreates, view]);

    const markedLayouts = previewMarks.map((operation) => ({
        operation,
        rect: getLiveNodeRect(canvasContainerRef.current, nodeElementCacheRef.current, operation.nodeId),
    })).filter((item): item is { operation: ProductionDiffOperation; rect: DOMRect } => Boolean(item.rect));
    const connectionLayouts = previewConnections.map((operation) => ({
        operation,
        from: getLiveNodeRect(canvasContainerRef.current, nodeElementCacheRef.current, operation.fromNodeId),
        to: getLiveNodeRect(canvasContainerRef.current, nodeElementCacheRef.current, operation.toNodeId),
    })).filter((item) => item.from && item.to);

    const syncGeometry = (publishedView?: ViewState) => {
        // 未显式收到本画布的视口事件时，只使用当前组件持有的 view。
        // 全局 latest 可能仍属于刚离开的项目，回到画布时会把边界框错位到旧坐标。
        const latest = publishedView ?? viewRef.current;
        const viewToUse = Number.isFinite(latest.zoom) && latest.zoom > 0 ? latest : viewRef.current;
        const liveBounds: ProductionZoneBounds | null = computeProductionZoneScreenBounds({
            containerRect: containerRectRef.current,
            view: viewToUse,
            nodes: nodesRef.current,
            nodeById: nodeByIdRef.current,
            nodeIds: zoneNodeIdsRef.current,
            livePosition: getCanvasNodeDragLivePosition,
        });
        const screenWidth = window.innerWidth;
        const barLeft = Math.max(
            12,
            Math.min(screenWidth - 396, liveBounds ? liveBounds.left : screenWidth / 2 - 190),
        );
        const barTop = productionZoneBarScreenTop(liveBounds?.top);
        const interacting = isCanvasViewInteracting() || interactionActive;
        const stable = (value: number) => stabilizeProductionZoneScreenValue(value, {
            interacting,
            devicePixelRatio: window.devicePixelRatio,
        });
        const boundaryLeft = liveBounds ? stable(liveBounds.left - PRODUCTION_ZONE_INSET_PX) : 0;
        const boundaryTop = liveBounds ? stable(liveBounds.top - PRODUCTION_ZONE_INSET_PX) : 0;
        const boundaryWidth = liveBounds ? stable(liveBounds.width + PRODUCTION_ZONE_INSET_PX * 2) : 0;
        const boundaryHeight = liveBounds ? stable(liveBounds.height + PRODUCTION_ZONE_INSET_PX * 2) : 0;
        const snappedBarLeft = stable(barLeft);
        const snappedBarTop = stable(barTop);
        const geometryKey = liveBounds
            ? `${boundaryLeft}:${boundaryTop}:${boundaryWidth}:${boundaryHeight}:${snappedBarLeft}:${snappedBarTop}`
            : `none:${snappedBarLeft}:${snappedBarTop}`;

        if (geometryKey === lastGeometryRef.current) return;
        lastGeometryRef.current = geometryKey;
        const boundary = boundaryRef.current;
        if (boundary && liveBounds) {
            boundary.style.transform = `translate3d(${boundaryLeft}px, ${boundaryTop}px, 0)`;
            boundary.style.width = `${boundaryWidth}px`;
            boundary.style.height = `${boundaryHeight}px`;
            boundary.style.display = '';
        } else if (boundary) {
            boundary.style.display = 'none';
        }
        const bar = barRef.current;
        if (bar) {
            bar.style.transform = `translate3d(${snappedBarLeft}px, ${snappedBarTop}px, 0)`;
        }
    };
    syncGeometryRef.current = syncGeometry;

    useLayoutEffect(() => {
        const cache = nodeElementCacheRef.current;
        cache.clear();
        if (!run || hidden || !showOverlay) return undefined;
        const container = canvasContainerRef.current;
        if (!container) return undefined;
        const updateContainerRect = () => {
            const rect = container.getBoundingClientRect();
            containerRectRef.current = { left: rect.left, top: rect.top };
        };
        updateContainerRect();
        indexProductionNodeElements(container, cache);
        const observer = new MutationObserver((records) => {
            for (const record of records) {
                for (const node of record.removedNodes) updateProductionNodeElementCache(cache, node, false);
                for (const node of record.addedNodes) updateProductionNodeElementCache(cache, node, true);
            }
        });
        observer.observe(container, { childList: true, subtree: true });
        const syncZoneGeometry = () => {
            updateContainerRect();
            syncGeometryRef.current(viewRef.current);
        };
        const resizeObserver = typeof ResizeObserver !== 'undefined'
            ? new ResizeObserver(() => {
                if (isCanvasWindowResizing()) return;
                syncZoneGeometry();
            })
            : null;
        resizeObserver?.observe(container);
        const handleWindowGeometry = () => {
            noteCanvasWindowResize();
        };
        const unsubscribeResizeRelease = subscribeCanvasWindowResizeRelease(syncZoneGeometry);
        window.addEventListener('resize', handleWindowGeometry);
        return () => {
            observer.disconnect();
            resizeObserver?.disconnect();
            unsubscribeResizeRelease();
            window.removeEventListener('resize', handleWindowGeometry);
            cache.clear();
            containerRectRef.current = null;
        };
    }, [canvasContainerRef, hidden, run?.id, showOverlay]);

    useLayoutEffect(() => {
        if (!run || hidden || !showOverlay) return undefined;

        const handleInteraction = (active: boolean) => {
            if (!active) syncGeometryRef.current(viewRef.current);
        };
        const handleView = (nextView: ViewState) => syncGeometryRef.current(nextView);

        syncGeometryRef.current(viewRef.current);
        const unsubscribeInteraction = subscribeCanvasViewInteracting(handleInteraction);
        const unsubscribeView = subscribeCanvasView(handleView);
        const unsubscribePan = subscribeCanvasViewPanFrame(handleView);

        return () => {
            unsubscribeInteraction();
            unsubscribeView();
            unsubscribePan();
        };
    }, [canvasContainerRef, hidden, run?.id, showOverlay, zoneNodeKey]);

    useLayoutEffect(() => {
        if (!run || hidden || !showOverlay || isCanvasViewInteracting() || interactionActive) return;
        syncGeometryRef.current(viewRef.current);
    }, [hidden, interactionActive, nodes, run?.id, showOverlay, view]);

    if (!run || hidden || !showOverlay) return null;

    const progress = productionRunProgress(run);
    const isBusy = run.status === 'planning' || run.status === 'running' || run.status === 'waiting_generation' || run.status === 'queued';
    const canPauseAgent = run.status === 'planning' || run.status === 'running' || run.status === 'waiting_approval' || run.status === 'queued' || run.status === 'waiting_generation';
    const canManuallyComplete = isBusy
        && occupancy.running === 0
        && occupancy.queued === 0
        && occupancy.paused === 0;
    const canUndo =
        run.changeSets.length > 0 &&
        hasProductionRunUndo(run.id) &&
        run.status !== 'running' &&
        run.status !== 'planning';
    const riskLabel = run.preflight.riskLevel === 'high'
        ? '高风险'
        : run.preflight.riskLevel === 'medium'
          ? '需留意'
          : '低风险';

    return (
        <>
            {bounds ? (
                <div
                    ref={boundaryRef}
                    className={`production-zone-boundary is-${run.status} ${isDark ? 'is-dark' : 'is-light'}`}
                    aria-hidden
                />
            ) : null}
            {preview ? (
                <div className="production-diff-layer" aria-label={tUi("执行前画布改动预览")}>
                    {connectionLayouts.length > 0 ? (
                        <svg className="production-diff-connections" aria-hidden>
                            {connectionLayouts.map(({ operation, from, to }) => (
                                <line
                                    key={operation.id}
                                    x1={(from?.left ?? 0) + (from?.width ?? 0) / 2}
                                    y1={(from?.top ?? 0) + (from?.height ?? 0) / 2}
                                    x2={(to?.left ?? 0) + (to?.width ?? 0) / 2}
                                    y2={(to?.top ?? 0) + (to?.height ?? 0) / 2}
                                />
                            ))}
                        </svg>
                    ) : null}
                    {ghostLayouts.map(({ operation, ...style }) => (
                        <div key={operation.id} className="production-diff-ghost is-create" style={style}>
                            <GitCompare size={15} />
                            <span>{tUi(operation.label)}</span>
                            <small>{operation.nodeType || 'node'}{tUi(" · 尚未写入")}</small>
                        </div>
                    ))}
                    {previewCreates.length > ghostLayouts.length ? (
                        <div className="production-diff-more">
                            +{previewCreates.length - ghostLayouts.length}{tUi(" 个新增节点")}</div>
                    ) : null}
                    {markedLayouts.map(({ operation, rect: nodeRect }) => (
                        <div
                            key={operation.id}
                            className={`production-diff-node-mark is-${operation.kind}`}
                            style={{
                                left: nodeRect.left - 5,
                                top: nodeRect.top - 5,
                                width: nodeRect.width + 10,
                                height: nodeRect.height + 10,
                            }}
                        >
                            <span>{tUi(operation.label)}</span>
                        </div>
                    ))}
                </div>
            ) : null}
            <section
                ref={barRef}
                className={`production-zone-bar ${isDark ? 'is-dark' : 'is-light'} is-${run.status}`}
                aria-label={tUi("画布生产任务")}
            >
                <div className="production-zone-bar__main">
                    <span className="production-zone-bar__icon">
                        {isBusy ? <Loader2 size={14} className="production-zone-spin" /> : <Sparkles size={14} />}
                    </span>
                    <button
                        type="button"
                        className="production-zone-bar__summary"
                        onClick={() => setExpanded((value) => !value)}
                        title={run.goal}
                    >
                        <span className="production-zone-bar__name">{run.name}</span>
                        <span className="production-zone-bar__meta">
                            {tUi(STATUS_LABEL[run.status])}
                            {progress.total > 0 ? ` · ${progress.completed}/${progress.total}` : ''}
                            {tUi(" · {0}/{1} 并发 · {2} 排队", occupancy.running, occupancy.maxConcurrent, occupancy.queued)}
                            {` · ${run.scope.label}`}
                        </span>
                    </button>
                    <button
                        type="button"
                        className="production-zone-bar__button"
                        onClick={openChatPanel}
                        title={run.status === 'waiting_approval' ? tUi("打开对话完成批准") : tUi("打开生产任务")}
                    >
                        <MessageSquare size={13} />
                    </button>
                    <button
                        type="button"
                        className="production-zone-bar__button"
                        onClick={() => openProductionCenter('current', { runId: run.id })}
                        title={tUi("打开生产中心")}
                    >
                        <LayoutDashboard size={13} />
                    </button>
                    <CanvasProductionPermissionPopover
                        runId={run.id}
                        value={run.permissionProfile}
                        isDark={isDark}
                    />
                    {canManuallyComplete ? (
                        <button
                            type="button"
                            className="production-zone-bar__button is-resume"
                            onClick={() => completeActiveProductionRun(run.id)}
                            title={tUi("结果已在画布上，手动结束本次生产任务")}
                        >
                            <Check size={13} />
                        </button>
                    ) : canPauseAgent ? (
                        <button
                            type="button"
                            className="production-zone-bar__button"
                            onClick={() => window.dispatchEvent(new CustomEvent('productionRunPauseRequested', {
                                detail: { runId: run.id },
                            }))}
                            title={tUi("暂停当前 Agent；已经提交的图片生成任务不会被撤回")}
                        >
                            <Pause size={13} />
                        </button>
                    ) : run.status === 'paused' ? (
                        <button
                            type="button"
                            className="production-zone-bar__button is-resume"
                            onClick={() => window.dispatchEvent(new CustomEvent('productionRunResumeRequested', {
                                detail: { runId: run.id },
                            }))}
                            title={tUi("从准确步骤继续当前生产任务")}
                        >
                            <Play size={13} />
                        </button>
                    ) : null}
                    {canUndo ? (
                        <button
                            type="button"
                            className="production-zone-bar__button"
                            onClick={() => {
                                window.dispatchEvent(new CustomEvent('productionRunUndoRequested', {
                                    detail: {
                                        runId: run.id,
                                        affectedNodeIds: [...affectedNodeIds],
                                        expectedRevision: run.currentStateVersion,
                                    },
                                }));
                            }}
                            title={tUi("撤销本次 Agent 对画布造成的变化")}
                        >
                            <Undo2 size={13} />
                        </button>
                    ) : null}
                    <button
                        type="button"
                        className="production-zone-bar__button"
                        onClick={() => setExpanded((value) => !value)}
                        title={expanded ? tUi("收起") : tUi("展开预检")}
                    >
                        <ChevronDown size={13} className={expanded ? 'rotate-180' : ''} />
                    </button>
                    {!isBusy ? (
                        <button
                            type="button"
                            className="production-zone-bar__button"
                            onClick={() => dismissProductionRun(run.id)}
                            title={tUi("隐藏生产任务")}
                        >
                            <X size={13} />
                        </button>
                    ) : null}
                </div>
                <div className="production-zone-bar__progress" aria-hidden>
                    <i style={{ width: `${progress.total > 0 ? progress.percent : isBusy ? 34 : 100}%` }} />
                </div>
                {preview ? (
                    <div className="production-diff-approval">
                        <div className="production-diff-approval__copy">
                            <strong><GitCompare size={13} /> {preview.title}</strong>
                            <span>{preview.summary || tUi("检查即将发生的画布改动")}</span>
                        </div>
                        <div className="production-diff-approval__actions">
                            <button
                                type="button"
                                onClick={() => resolveProductionDiffPreview(preview.id, false)}
                            >
                                <X size={13} />{tUi(" 取消")}</button>
                            <button
                                type="button"
                                className="is-primary"
                                onClick={() => resolveProductionDiffPreview(preview.id, true)}
                            >
                                <Check size={13} />{tUi(" 应用改动")}</button>
                        </div>
                    </div>
                ) : null}
                {expanded ? (
                    <div className="production-zone-bar__details">
                        <p>{run.preflight.summary}</p>
                        <div className="production-zone-bar__chips">
                            <span>{run.preflight.inputNodeCount}{tUi(" 个输入节点")}</span>
                            <span>{run.preflight.estimatedJobCount || tUi("待定")}{tUi(" 项任务")}</span>
                            <span className={`is-risk-${run.preflight.riskLevel}`}>
                                <ShieldAlert size={11} /> {tUi(riskLabel)}
                            </span>
                            <span>{tUi("并发上限 ")}{productionRunMaxConcurrentJobs(run)}</span>
                            <span>{occupancy.running}/{occupancy.maxConcurrent}{tUi(" 占用 · ")}{occupancy.queued}{tUi(" 排队")}</span>
                        </div>
                        {run.preflight.requiresApproval.length > 0 ? (
                            <p>{tUi("需要批准：")}{run.preflight.requiresApproval.join('、')}</p>
                        ) : null}
                        {run.preflight.warnings.map((warning) => (
                            <p key={warning} className="production-zone-bar__warning">{warning}</p>
                        ))}
                        {run.tasks.length > 0 || (run.pendingToolCalls?.length ?? 0) > 0 ? (
                            <div className="production-zone-bar__steps">
                                {run.tasks.map((task) => (
                                    <p key={task.id}>
                                        {task.status === 'completed' ? tUi("已完成") : task.status === 'queued' ? tUi("排队中") : task.status === 'running' ? tUi("进行中") : task.status === 'blocked' ? tUi("受阻") : tUi("未完成")} · {task.title}
                                    </p>
                                ))}
                                {(run.pendingToolCalls ?? []).map((step) => (
                                    <p key={step.toolCallId} className="production-zone-bar__warning">
                                        {tUi("未执行 · ")}{step.summary}
                                        {step.abortReason === 'ABORTED_BEFORE_DISPATCH' ? tUi(" · 暂停于派发前") : ''}
                                    </p>
                                ))}
                            </div>
                        ) : null}
                        <button
                            type="button"
                            className="production-zone-bar__button production-zone-bar__save-recipe"
                            onClick={() => {
                                const recipe = saveProductionRecipeFromRun({ run, nodes, connections });
                                openProductionRecipePanel(recipe.id);
                            }}
                        >
                            <Bookmark size={12} />{tUi(" 存为生产模板")}</button>
                    </div>
                ) : null}
            </section>
        </>
    );
}

/**
 * 常量层 memo：组件常驻 AppFloatingOverlays（父级每次画布渲染都会经过它）。
 * 未包裹时拖动起手 / 松手 / 节点拖动等父级 state 变化都会让它整树重渲染，
 * 即便内部没有生产 run 也会执行函数体（过去连带每次 getBoundingClientRect 强制布局）。
 * props 为引用稳定数据（nodes/view 仅内容变化时更换引用），浅比较即可拦住无关重渲染。
 */
export const CanvasProductionZone = React.memo(CanvasProductionZoneImpl);
