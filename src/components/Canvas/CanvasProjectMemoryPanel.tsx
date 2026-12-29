import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
    ArrowLeft,
    BrainCircuit,
    Check,
    Edit3,
    Eye,
    EyeOff,
    FileClock,
    FolderKanban,
    Image as ImageIcon,
    ImagePlus,
    ListChecks,
    Maximize2,
    Minus,
    Network,
    Pin,
    PinOff,
    Plus,
    RotateCcw,
    Scale,
    Shuffle,
    Sparkles,
    Trash2,
    UserRound,
    Workflow,
    X,
} from 'lucide-react';
import type { CanvasNode, HistoryItem } from '../../types';
import {
    PERSONAL_MEMORY_CATEGORIES,
    confirmProjectMemoryCandidate,
    dismissProjectMemoryCandidate,
    getProjectMemoryGraphPositions,
    getProjectMemoryGraphView,
    governProjectMemoryLifecycle,
    listProjectMemoryUsage,
    removeProjectMemoryEvidence,
    removeProjectMemoryItems,
    restoreProjectMemoryItem,
    purgeProjectMemoryItems,
    setProjectMemoryGraphPositions,
    setProjectMemoryGraphView,
    setProjectMemoryLayout,
    toggleProjectMemoryPinned,
    toggleProjectMemoryItemEnabled,
    upsertProjectMemoryItem,
    useProjectMemoryState,
    type ProjectMemoryCategory,
    type ProjectMemoryEvidence,
    type ProjectMemoryItem,
    type ProjectMemoryGraphView,
} from '../../stores/projectMemoryStore';
import {
    closeProjectMemoryPanel,
    useProjectMemoryPanelState,
} from '../../stores/projectMemoryPanelStore';
import { openProductionCenter } from '../../stores/productionCenterStore';
import { openHistoryPanel } from '../../utils/historyPanelOpenStore';
import { openChatPanel } from '../../utils/chatPanelOpenStore';
import { getProductionHistoryRecord } from '../../utils/productionHistory';
import { getProductionRecipe } from '../../stores/productionRecipeStore';
import { getRetainedProductionRun } from '../../stores/productionRunStore';
import {
    getProjectMemoryEvidenceThumbSize,
    type ProjectMemoryEvidenceThumbSize,
} from '../../utils/projectMemoryEvidenceThumb';
import { getCanvasNodeThumbSyncUrl } from '../../utils/canvasNodeThumbUrl';
import { acceptCanvasLightShellDisplayUrl } from '../../utils/canvasDisplayLoadPolicy';

import {
    applyGraphPositionOverrides,
    buildProjectMemoryGraph,
    computeGraphViewportWindow,
    curvePath,
    editorPoint,
    GRAPH_EDGE_FULL_RENDER_LIMIT,
    GRAPH_FULL_RENDER_ITEM_LIMIT,
    graphBounds,
    graphPointByKey,
    isPointInGraphWindow,
    readGraphPositionOverrides,
    sameGraphViewportWindow,
    type ProjectMemoryGraphPoint,
    type ProjectMemoryGraphPositionOverrides,
    type ProjectMemoryGraphViewportWindow,
} from './projectMemory/projectMemoryGraph';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { ProjectMemoryEvidencePreview } from './projectMemory/ProjectMemoryEvidencePreview';


type MemoryEditorState = {
    itemId?: string;
    category: ProjectMemoryCategory;
    content: string;
    evidenceNodeIds: string[];
};

function canvasNodeLabel(node?: CanvasNode, fallback = '画布节点'): string {
    if (!node) return fallback;
    const value = node as CanvasNode & Record<string, unknown>;
    return String(value.name || value.title || node.type || node.id).trim().slice(0, 80);
}

function isInlineMediaUrl(value: string): boolean {
    return /^(data:|blob:)/i.test(value);
}

function canvasNodeThumb(node?: CanvasNode): string {
    if (!node) return '';
    const synced = acceptCanvasLightShellDisplayUrl(getCanvasNodeThumbSyncUrl(node));
    if (synced && !isInlineMediaUrl(synced)) return synced;
    const settings = (node.settings || {}) as Record<string, unknown>;
    const fallbacks = [
        settings._ossThumbnailUrl,
        node.thumbnailUrl,
        settings._ossRemoteUrl,
    ];
    for (const candidate of fallbacks) {
        const url = acceptCanvasLightShellDisplayUrl(typeof candidate === 'string' ? candidate : '');
        if (url && !isInlineMediaUrl(url)) return url;
    }
    return '';
}

function displayEvidenceLabel(label: string, missing: boolean): string {
    const text = String(label || '').trim().replace(/^@\d+\s+/, '');
    if (!text || isInlineMediaUrl(text) || (/^https?:\/\//i.test(text) && text.length > 96)) {
        return missing ? '来源已失效' : '图片';
    }
    return missing ? `${text} · 已失效` : text;
}

function displayMemoryContent(content: string): string {
    return String(content || '').replace(/data:image\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/gi, '[图片]');
}

function categoryIcon(category: ProjectMemoryCategory): React.ReactNode {
    switch (category) {
        case 'brand': return <Sparkles size={15} />;
        case 'progress': return <FileClock size={15} />;
        case 'rules': return <Scale size={15} />;
        case 'assets': return <ImageIcon size={15} />;
        case 'user': return <UserRound size={15} />;
        case 'workflow': return <Workflow size={15} />;
        case 'projects': return <FolderKanban size={15} />;
        case 'corrections': return <Edit3 size={15} />;
        default: return <BrainCircuit size={15} />;
    }
}

function memoryPlaceholder(category: ProjectMemoryCategory): string {
    switch (category) {
        case 'brand': return '这个项目已经确认的品牌、风格或视觉方向……';
        case 'progress': return '项目当前进展、已经完成的内容或下一步……';
        case 'rules': return 'Agent 在这个项目中需要长期遵守的规则……';
        case 'assets': return '关键素材的用途、身份或与项目的关系……';
        case 'user': return '描述你的身份、偏好或背景...';
        case 'workflow': return '希望以后重复使用的工作流程、输出格式或做事顺序...';
        case 'projects': return '跨项目都需要记住的项目关系...';
        case 'corrections': return '需要以后避免重复的错误或纠正...';
        default: return '写下希望长期记住的内容...';
    }
}

export function CanvasProjectMemoryPanel({
    isDark,
    projectId,
    nodes,
    history,
    selectedNodeIds,
    onFocusCanvasNode,
    open,
    onClose = closeProjectMemoryPanel,
    returnLabel = '返回画布',
    onInspectEvidence,
}: {
    isDark: boolean;
    projectId?: string | null;
    projectName?: string;
    currentChatId?: string;
    nodes: CanvasNode[];
    history: HistoryItem[];
    selectedNodeIds: Set<string>;
    onFocusCanvasNode?: (node: CanvasNode) => void;
    open?: boolean;
    onClose?: () => void;
    returnLabel?: string;
    onInspectEvidence?: (source: ProjectMemoryEvidence) => void;
}) {
    useUiLanguage();
    const panelState = useProjectMemoryPanelState();
    const panel = { ...panelState, open: open ?? panelState.open };
    const memoryState = useProjectMemoryState();
    const [editor, setEditor] = useState<MemoryEditorState | null>(null);
    const [deleteTarget, setDeleteTarget] = useState<ProjectMemoryItem[] | null>(null);
    const [batchMode, setBatchMode] = useState(false);
    const [selectedMemoryIds, setSelectedMemoryIds] = useState<Set<string>>(new Set());
    const [purgeTarget, setPurgeTarget] = useState<ProjectMemoryItem[] | null>(null);
    const [helpOpen, setHelpOpen] = useState(false);
    const [auditOpen, setAuditOpen] = useState(false);
    const [auditTab, setAuditTab] = useState<'usage' | 'trash'>('usage');
    const [activeBranch, setActiveBranch] = useState<{ category: ProjectMemoryCategory; itemId?: string } | null>(null);
    const [evidenceThumbSizes, setEvidenceThumbSizes] = useState<Record<string, ProjectMemoryEvidenceThumbSize>>({});
    const [graphViewportWindow, setGraphViewportWindow] = useState<ProjectMemoryGraphViewportWindow | null>(null);
    const viewportRef = useRef<HTMLDivElement>(null);
    const marqueeElementRef = useRef<HTMLDivElement>(null);
    const marqueeRef = useRef<{
        pointerId: number;
        x: number;
        y: number;
        viewport: DOMRect;
        cards: { id: string; rect: DOMRect }[];
    } | null>(null);
    const suppressMarqueeClickRef = useRef(false);
    const worldRef = useRef<HTMLDivElement>(null);
    const zoomLabelRef = useRef<HTMLSpanElement>(null);
    const viewMotionTimerRef = useRef<number | null>(null);
    const viewPersistTimerRef = useRef<number | null>(null);
    const edgeElementRefs = useRef(new Map<string, SVGPathElement>());
    const suppressNodeClickRef = useRef<string | null>(null);
    const viewRef = useRef<ProjectMemoryGraphView>({ x: 0, y: 0, zoom: 0.88 });
    const panRef = useRef<{
        pointerId: number;
        x: number;
        y: number;
        viewX: number;
        viewY: number;
        moved: boolean;
    } | null>(null);
    const nodeDragRef = useRef<{
        key: string;
        pointerId: number;
        startX: number;
        startY: number;
        origin: ProjectMemoryGraphPoint;
        current: ProjectMemoryGraphPoint;
        element: HTMLElement;
        moved: boolean;
        frame: number | null;
        edges: { path: SVGPathElement; from?: ProjectMemoryGraphPoint; to?: ProjectMemoryGraphPoint }[];
    } | null>(null);
    const gridRef = useRef<HTMLDivElement>(null);
    const gridSpacingRef = useRef(0);
    const viewFrameRef = useRef<number | null>(null);
    const inertiaFrameRef = useRef<number | null>(null);
    const panSamplesRef = useRef<{ t: number; x: number; y: number }[]>([]);

    const scope = 'personal' as const;
    const layout = memoryState.layout[scope];
    const categories = PERSONAL_MEMORY_CATEGORIES as ReadonlyArray<{
        id: ProjectMemoryCategory;
        label: string;
    }>;
    const graphIdentity = `${scope}:__personal__:${layout}`;
    const [positionsByGraph, setPositionsByGraph] = useState<Record<string, ProjectMemoryGraphPositionOverrides>>(() => {
        const stored = getProjectMemoryGraphPositions(graphIdentity);
        return { [graphIdentity]: Object.keys(stored).length ? stored : readGraphPositionOverrides(graphIdentity) };
    });
    const positionOverrides = positionsByGraph[graphIdentity] ?? memoryState.graphPositions[graphIdentity] ?? {};
    const scopedItems = useMemo(
        () => memoryState.items.filter((item) => item.scope === 'personal'),
        [memoryState.items],
    );
    const visibleItems = useMemo(
        () => scopedItems.filter((item) => item.status !== 'deleted'),
        [scopedItems],
    );
    const refreshGraphViewportWindow = () => {
        // 小图直接全量渲染；大图仅挂载视口附近的卡片，平移期间由同一个合成层整体移动。
        if (visibleItems.length < GRAPH_FULL_RENDER_ITEM_LIMIT) {
            setGraphViewportWindow((current) => (current === null ? current : null));
            return;
        }
        const viewport = viewportRef.current;
        if (!viewport) return;
        const next = computeGraphViewportWindow(visibleItems.length, {
            width: viewport.clientWidth,
            height: viewport.clientHeight,
        }, viewRef.current);
        setGraphViewportWindow((current) => sameGraphViewportWindow(current, next) ? current : next);
    };
    const scopedItemIds = useMemo(() => new Set(scopedItems.filter(item => item.status !== 'deleted').map((item) => item.id)), [scopedItems]);
    const usageRecords = useMemo(
        () => listProjectMemoryUsage({ limit: 100 }).filter((record) => scopedItemIds.has(record.memoryId)),
        [memoryState.usageRecords, scopedItemIds],
    );
    const memoryById = useMemo(() => new Map(scopedItems.map(item => [item.id, item])), [scopedItems]);
    const usageItems = useMemo(() => [...new Set(usageRecords.map(record => record.memoryId))]
        .map(id => memoryById.get(id)!).filter(Boolean), [usageRecords, memoryById]);
    useEffect(() => {
        setSelectedMemoryIds(new Set()); setBatchMode(false); setDeleteTarget(null);
    }, [projectId, panel.scope]);
    const toggleMemorySelection = (id: string) => setSelectedMemoryIds(previous => {
        const next = new Set(previous); if (next.has(id)) next.delete(id); else next.add(id); return next;
    });
    const batchActions = (items: ProjectMemoryItem[], permanent = false) => {
        const selected = items.filter(item => selectedMemoryIds.has(item.id));
        return <div className="project-memory-panel__batch-actions">
            {batchMode ? <>
                <button type="button" onClick={() => setSelectedMemoryIds(previous => {
                    const next = new Set(previous);
                    for (const item of items) { if (selected.length === items.length) next.delete(item.id); else next.add(item.id); }
                    return next;
                })}>{items.length > 0 && selected.length === items.length ? tUi("取消全选") : tUi("全选")}</button>
                <button type="button" className="is-danger" disabled={!selected.length} onClick={() => permanent ? setPurgeTarget(selected) : setDeleteTarget(selected)}>
                    <Trash2 size={13} /> {permanent ? tUi("永久删除所选") : tUi("删除所选")} {selected.length || ''}
                </button>
            </> : null}
            <button type="button" onClick={() => { setBatchMode(!batchMode); setSelectedMemoryIds(new Set()); }}>
                {batchMode ? tUi("完成") : tUi("批量管理")}
            </button>
        </div>;
    };
    const latestUsageRunId = usageRecords.find((record) => record.runId)?.runId;
    const deletedItems = useMemo(
        () => scopedItems
            .filter((item) => item.status === 'deleted')
            .sort((a, b) => (b.deletedAt ?? b.updatedAt) - (a.deletedAt ?? a.updatedAt)),
        [scopedItems],
    );
    const baseGraph = useMemo(() => buildProjectMemoryGraph(layout, categories, visibleItems), [categories, layout, visibleItems]);
    const graph = useMemo(
        () => applyGraphPositionOverrides(baseGraph, positionOverrides),
        [baseGraph, positionOverrides],
    );
    const renderedMemoryItems = useMemo(
        () => graphViewportWindow
            ? visibleItems.filter((item) => editor?.itemId === item.id || isPointInGraphWindow(graph.memory.get(item.id), graphViewportWindow))
            : visibleItems.length >= GRAPH_FULL_RENDER_ITEM_LIMIT ? visibleItems.slice(0, GRAPH_FULL_RENDER_ITEM_LIMIT) : visibleItems,
        [editor?.itemId, graph, graphViewportWindow, visibleItems],
    );
    const renderedEvidenceEntries = useMemo(
        () => (graphViewportWindow || visibleItems.length < GRAPH_FULL_RENDER_ITEM_LIMIT ? visibleItems : visibleItems.slice(0, GRAPH_FULL_RENDER_ITEM_LIMIT)).flatMap((item) => item.evidence
            .map((source) => ({ item, source, key: `${item.id}:${source.id}` }))
            .filter((entry) => isPointInGraphWindow(graph.evidence.get(entry.key), graphViewportWindow))),
        [graph, graphViewportWindow, visibleItems],
    );
    const renderedEdges = useMemo(
        () => graphViewportWindow
            ? graph.edges.filter((edge) => isPointInGraphWindow(edge.from, graphViewportWindow) || isPointInGraphWindow(edge.to, graphViewportWindow))
            : graph.edges.length >= GRAPH_EDGE_FULL_RENDER_LIMIT ? graph.edges.slice(0, GRAPH_EDGE_FULL_RENDER_LIMIT) : graph.edges,
        [graph, graphViewportWindow],
    );
    const graphRef = useRef(graph);
    graphRef.current = graph;
    const nodeById = useMemo(() => new Map(nodes.map((node) => [String(node.id), node])), [nodes]);
    const selectedNodes = useMemo(
        () => nodes.filter((node) => selectedNodeIds.has(String(node.id))).slice(0, 12),
        [nodes, selectedNodeIds],
    );
    const activeEditorPoint = useMemo(
        () => editor ? editorPoint(graph, editor) : undefined,
        [editor, graph],
    );

    useEffect(() => {
        if (panel.open) governProjectMemoryLifecycle();
    }, [graphIdentity, panel.open]);

    const writeView = () => {
        viewFrameRef.current = null;
        const next = viewRef.current;
        if (worldRef.current) {
            worldRef.current.style.transform = `translate3d(${next.x}px, ${next.y}px, 0) scale(${next.zoom})`;
        }
        // 点阵放在独立合成层上，平移只改 transform，不触发整屏背景重绘；只有缩放才改 background-size。
        const grid = gridRef.current;
        if (grid) {
            const spacing = 18 * next.zoom;
            const mod = (value: number) => ((value % spacing) + spacing) % spacing;
            if (gridSpacingRef.current !== spacing) {
                gridSpacingRef.current = spacing;
                grid.style.backgroundSize = `${spacing}px ${spacing}px`;
            }
            grid.style.transform = `translate3d(${mod(next.x)}px, ${mod(next.y)}px, 0)`;
        }
        if (zoomLabelRef.current) zoomLabelRef.current.textContent = `${Math.round(next.zoom * 100)}%`;
    };

    // 指针事件可能高于刷新率，合并到每帧一次写 DOM；viewRef 立即更新，后续计算始终基于最新视图。
    const applyView = (next: ProjectMemoryGraphView, immediate = false) => {
        viewRef.current = next;
        if (immediate) {
            if (viewFrameRef.current !== null) window.cancelAnimationFrame(viewFrameRef.current);
            writeView();
            return;
        }
        if (viewFrameRef.current === null) viewFrameRef.current = window.requestAnimationFrame(writeView);
    };

    const setInteracting = (value: boolean) => {
        viewportRef.current?.classList.toggle('is-interacting', value);
    };

    const stopInertia = () => {
        if (inertiaFrameRef.current === null) return;
        window.cancelAnimationFrame(inertiaFrameRef.current);
        inertiaFrameRef.current = null;
        viewportRef.current?.classList.remove('is-panning');
        setInteracting(false);
        persistView();
        refreshGraphViewportWindow();
    };

    const startInertia = (vx: number, vy: number) => {
        let last = performance.now();
        viewportRef.current?.classList.add('is-panning');
        setInteracting(true);
        const step = (now: number) => {
            const dt = Math.min(32, Math.max(1, now - last));
            last = now;
            const current = viewRef.current;
            applyView({ ...current, x: current.x + vx * dt, y: current.y + vy * dt }, true);
            // 时间常数约 300ms 的指数衰减，接近系统触控板的滑行手感。
            const decay = Math.exp(-dt / 300);
            vx *= decay;
            vy *= decay;
            if (Math.hypot(vx, vy) < 0.015) {
                inertiaFrameRef.current = null;
                viewportRef.current?.classList.remove('is-panning');
                setInteracting(false);
                persistView();
                refreshGraphViewportWindow();
                return;
            }
            inertiaFrameRef.current = window.requestAnimationFrame(step);
        };
        inertiaFrameRef.current = window.requestAnimationFrame(step);
    };

    const persistView = () => {
        const snapshot = viewRef.current;
        queueMicrotask(() => setProjectMemoryGraphView(graphIdentity, snapshot));
    };
    const scheduleViewPersist = (delay = 180) => {
        if (viewPersistTimerRef.current !== null) window.clearTimeout(viewPersistTimerRef.current);
        viewPersistTimerRef.current = window.setTimeout(() => {
            viewPersistTimerRef.current = null;
            persistView();
            refreshGraphViewportWindow();
        }, delay);
    };

    const zoomWorldAtClient = (clientX: number, clientY: number, deltaY: number) => {
        const viewport = viewportRef.current;
        if (!viewport) return;
        const current = viewRef.current;
        const zoom = Math.max(0.35, Math.min(1.6, current.zoom * Math.exp(-deltaY * 0.0012)));
        const rect = viewport.getBoundingClientRect();
        const pointerX = clientX - rect.left - rect.width / 2;
        const pointerY = clientY - rect.top - rect.height / 2;
        const worldX = (pointerX - current.x) / current.zoom;
        const worldY = (pointerY - current.y) / current.zoom;
        applyView({
            x: pointerX - worldX * zoom,
            y: pointerY - worldY * zoom,
            zoom,
        });
    };
    const stopInertiaRef = useRef(stopInertia);
    stopInertiaRef.current = stopInertia;
    const zoomWorldAtClientRef = useRef(zoomWorldAtClient);
    zoomWorldAtClientRef.current = zoomWorldAtClient;

    // React 的 onWheel 默认是 passive，不能 preventDefault；用原生非 passive 监听避免控制台报错
    useEffect(() => {
        if (!panel.open) return;
        const viewport = viewportRef.current;
        if (!viewport) return;
        const onWheel = (event: WheelEvent) => {
            if (event.target instanceof Element && event.target.closest('.project-memory-panel__inline-editor')) {
                event.stopPropagation();
                return;
            }
            event.preventDefault();
            if (marqueeRef.current) return;
            stopInertiaRef.current();
            zoomWorldAtClientRef.current(event.clientX, event.clientY, event.deltaY);
            scheduleViewPersist();
        };
        viewport.addEventListener('wheel', onWheel, { passive: false });
        return () => viewport.removeEventListener('wheel', onWheel);
    }, [graphIdentity, panel.open]);

    const cancelMarquee = () => {
        const marquee = marqueeRef.current;
        marqueeRef.current = null;
        if (marqueeElementRef.current) marqueeElementRef.current.style.display = 'none';
        viewportRef.current?.classList.remove('is-selecting');
        if (marquee && viewportRef.current?.hasPointerCapture(marquee.pointerId)) {
            viewportRef.current.releasePointerCapture(marquee.pointerId);
        }
    };

    useEffect(() => {
        window.addEventListener('blur', cancelMarquee);
        return () => {
            window.removeEventListener('blur', cancelMarquee);
            cancelMarquee();
        };
    }, [graphIdentity, panel.open]);

    useEffect(() => {
        setSelectedMemoryIds(new Set());
        setBatchMode(false);
    }, [panel.open, auditOpen, auditTab]);

    const beginNodeDrag = (event: React.PointerEvent<HTMLElement>, key: string, point: ProjectMemoryGraphPoint) => {
        const nestedControl = (event.target as HTMLElement).closest('button, textarea, input');
        if (event.button !== 0 || (nestedControl && nestedControl !== event.currentTarget)) return;
        event.stopPropagation();
        stopInertia();
        const element = event.currentTarget;
        // 按下时一次性收集相连的连线及对端坐标，拖动中每帧只更新这几条 path。
        const currentGraph = graphRef.current;
        const edges: NonNullable<typeof nodeDragRef.current>['edges'] = [];
        for (const edge of currentGraph.edges) {
            if (edge.fromKey !== key && edge.toKey !== key) continue;
            const path = edgeElementRefs.current.get(edge.id);
            if (!path) continue;
            edges.push({
                path,
                from: edge.fromKey === key ? undefined : graphPointByKey(currentGraph, edge.fromKey),
                to: edge.toKey === key ? undefined : graphPointByKey(currentGraph, edge.toKey),
            });
        }
        nodeDragRef.current = {
            key,
            pointerId: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            origin: point,
            current: point,
            element,
            moved: false,
            frame: null,
            edges,
        };
        element.setPointerCapture(event.pointerId);
    };

    const writeNodeDrag = () => {
        const drag = nodeDragRef.current;
        if (!drag) return;
        drag.frame = null;
        const point = drag.current;
        // 拖动中用 transform 偏移（只走合成），松手时再落到 left/top。
        drag.element.style.setProperty('--drag-x', `${point.x - drag.origin.x}px`);
        drag.element.style.setProperty('--drag-y', `${point.y - drag.origin.y}px`);
        for (const edge of drag.edges) {
            const from = edge.from ?? point;
            const to = edge.to ?? point;
            edge.path.setAttribute('d', curvePath(from, to));
        }
    };

    const moveNodeDrag = (event: React.PointerEvent<HTMLElement>) => {
        const drag = nodeDragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        event.stopPropagation();
        const dx = (event.clientX - drag.startX) / viewRef.current.zoom;
        const dy = (event.clientY - drag.startY) / viewRef.current.zoom;
        if (!drag.moved) {
            if (Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) <= 3) return;
            drag.moved = true;
            drag.element.classList.add('is-dragging');
            setInteracting(true);
        }
        drag.current = {
            x: Math.max(-5000, Math.min(5000, drag.origin.x + dx)),
            y: Math.max(-5000, Math.min(5000, drag.origin.y + dy)),
        };
        if (drag.frame === null) drag.frame = window.requestAnimationFrame(writeNodeDrag);
    };

    const endNodeDrag = (event: React.PointerEvent<HTMLElement>) => {
        const drag = nodeDragRef.current;
        if (!drag || drag.pointerId !== event.pointerId) return;
        event.stopPropagation();
        if (drag.frame !== null) window.cancelAnimationFrame(drag.frame);
        if (drag.moved) writeNodeDrag();
        nodeDragRef.current = null;
        try { drag.element.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
        if (!drag.moved) return;
        // 先把最终坐标写到 left/top 再清掉偏移，同一帧内完成，避免松手时闪回。
        drag.element.style.left = `${drag.current.x}px`;
        drag.element.style.top = `${drag.current.y}px`;
        drag.element.style.removeProperty('--drag-x');
        drag.element.style.removeProperty('--drag-y');
        drag.element.classList.remove('is-dragging');
        setInteracting(false);
        suppressNodeClickRef.current = drag.key;
        const currentOverrides = positionsByGraph[graphIdentity] ?? getProjectMemoryGraphPositions(graphIdentity);
        const nextOverrides = { ...currentOverrides, [drag.key]: drag.current };
        setPositionsByGraph((current) => ({ ...current, [graphIdentity]: nextOverrides }));
        queueMicrotask(() => setProjectMemoryGraphPositions(graphIdentity, nextOverrides));
        window.setTimeout(() => {
            if (suppressNodeClickRef.current === drag.key) suppressNodeClickRef.current = null;
        }, 0);
    };

    const consumeSuppressedNodeClick = (key: string): boolean => {
        if (suppressNodeClickRef.current !== key) return false;
        suppressNodeClickRef.current = null;
        return true;
    };

    const animateView = (next: ProjectMemoryGraphView) => {
        if (viewMotionTimerRef.current !== null) window.clearTimeout(viewMotionTimerRef.current);
        worldRef.current?.classList.add('is-view-animating');
        applyView(next);
        viewMotionTimerRef.current = window.setTimeout(() => {
            worldRef.current?.classList.remove('is-view-animating');
            viewMotionTimerRef.current = null;
            persistView();
            refreshGraphViewportWindow();
        }, 260);
    };

    const resetView = (animated = true) => {
        const viewport = viewportRef.current;
        const bounds = graphBounds(graph, activeEditorPoint);
        const width = Math.max(1, bounds.maxX - bounds.minX);
        const height = Math.max(1, bounds.maxY - bounds.minY);
        const availableWidth = Math.max(420, (viewport?.clientWidth ?? window.innerWidth) - 180);
        const availableHeight = Math.max(320, (viewport?.clientHeight ?? window.innerHeight) - 150);
        const zoom = Math.max(0.42, Math.min(1, availableWidth / width, availableHeight / height));
        const centerX = (bounds.minX + bounds.maxX) / 2;
        const centerY = (bounds.minY + bounds.maxY) / 2;
        const next = { x: -centerX * zoom, y: -centerY * zoom + 14, zoom };
        if (animated) animateView(next);
        else {
            applyView(next);
            persistView();
            refreshGraphViewportWindow();
        }
    };

    useEffect(() => {
        const stored = memoryState.graphPositions[graphIdentity];
        const legacy = stored && Object.keys(stored).length ? stored : readGraphPositionOverrides(graphIdentity);
        setPositionsByGraph((current) => {
            if (current[graphIdentity] === legacy) return current;
            return { ...current, [graphIdentity]: legacy };
        });
        if ((!stored || !Object.keys(stored).length) && Object.keys(legacy).length) {
            queueMicrotask(() => setProjectMemoryGraphPositions(graphIdentity, legacy));
        }
    }, [graphIdentity, memoryState.graphPositions]);

    useEffect(() => {
        if (!panel.open) return;
        const frame = window.requestAnimationFrame(() => {
            const saved = getProjectMemoryGraphView(graphIdentity);
            if (saved) applyView(saved);
            else resetView(false);
            window.requestAnimationFrame(refreshGraphViewportWindow);
        });
        return () => window.cancelAnimationFrame(frame);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [graphIdentity, memoryState.graphViews, panel.open]);

    useEffect(() => {
        if (!panel.open) return;
        const viewport = viewportRef.current;
        if (!viewport || typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(() => {
            window.requestAnimationFrame(refreshGraphViewportWindow);
        });
        observer.observe(viewport);
        const frame = window.requestAnimationFrame(refreshGraphViewportWindow);
        return () => {
            observer.disconnect();
            window.cancelAnimationFrame(frame);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [graph, panel.open]);

    useEffect(() => {
        if (!panel.open) return;
        setEditor(null);
        setDeleteTarget(null);
        setPurgeTarget(null);
        setHelpOpen(false);
        setActiveBranch(null);
    }, [graphIdentity, panel.open]);

    useEffect(() => () => {
        if (viewMotionTimerRef.current !== null) window.clearTimeout(viewMotionTimerRef.current);
        if (viewPersistTimerRef.current !== null) window.clearTimeout(viewPersistTimerRef.current);
        if (viewFrameRef.current !== null) window.cancelAnimationFrame(viewFrameRef.current);
        if (inertiaFrameRef.current !== null) window.cancelAnimationFrame(inertiaFrameRef.current);
        if (nodeDragRef.current?.frame != null) window.cancelAnimationFrame(nodeDragRef.current.frame);
    }, []);

    useEffect(() => {
        if (!panel.open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.target instanceof Element && event.target.closest('dialog')) return;
            if (event.key === 'Delete') {
                const target = event.target;
                if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
                // The memory panel owns Delete while open; never forward it to the underlying canvas.
                event.preventDefault();
                event.stopPropagation();
                if (auditOpen || editor || deleteTarget || purgeTarget || marqueeRef.current || event.repeat) return;
                const selected = visibleItems.filter(item => selectedMemoryIds.has(item.id));
                if (selected.length) setDeleteTarget(selected);
                return;
            }
            if (event.key !== 'Escape') return;
            if (marqueeRef.current) { event.preventDefault(); event.stopPropagation(); cancelMarquee(); }
            else if (purgeTarget) setPurgeTarget(null);
            else if (deleteTarget) setDeleteTarget(null);
            else if (editor) setEditor(null);
            else if (helpOpen) setHelpOpen(false);
            else onClose();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [auditOpen, deleteTarget, editor, helpOpen, onClose, panel.open, purgeTarget, selectedMemoryIds, visibleItems]);

    useEffect(() => {
        if (!panel.open || !activeEditorPoint) return;
        const frame = window.requestAnimationFrame(() => {
            const viewport = viewportRef.current;
            if (!viewport) return;
            const current = viewRef.current;
            const screenX = viewport.clientWidth / 2 + current.x + activeEditorPoint.x * current.zoom;
            const screenY = viewport.clientHeight / 2 + current.y + activeEditorPoint.y * current.zoom;
            const minX = 170;
            const maxX = viewport.clientWidth - 170;
            const minY = 132;
            const maxY = viewport.clientHeight - 126;
            const dx = screenX < minX ? minX - screenX : screenX > maxX ? maxX - screenX : 0;
            const dy = screenY < minY ? minY - screenY : screenY > maxY ? maxY - screenY : 0;
            if (dx || dy) animateView({ ...current, x: current.x + dx, y: current.y + dy });
        });
        return () => window.cancelAnimationFrame(frame);
        // The editor content changes on every keystroke; only its graph position should recenter.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeEditorPoint?.x, activeEditorPoint?.y, editor?.category, editor?.itemId, panel.open]);

    if (!panel.open) return null;

    const openEditor = (category: ProjectMemoryCategory, item?: ProjectMemoryItem) => {
        setEditor({
            itemId: item?.id,
            category,
            content: item?.content || '',
            evidenceNodeIds: item?.evidence
                .filter((source) => source.type === 'canvas_node')
                .map((source) => source.sourceId) ?? selectedNodes.map((node) => String(node.id)),
        });
        setDeleteTarget(null);
        setActiveBranch({ category, itemId: item?.id });
    };

    const saveEditor = () => {
        if (!editor?.content.trim()) return;
        const previous = editor.itemId ? memoryState.items.find((item) => item.id === editor.itemId) : undefined;
        const retainedEvidence = previous?.evidence.filter((source) => source.type !== 'canvas_node') ?? [];
        const nodeEvidence: ProjectMemoryEvidence[] = editor.evidenceNodeIds.map((sourceId) => previous?.evidence.find((source) => source.type === 'canvas_node' && source.sourceId === sourceId) ?? ({
            id: `evidence-node-${sourceId}`,
            type: 'canvas_node',
            sourceId,
            label: canvasNodeLabel(nodeById.get(sourceId), sourceId),
        }));
        upsertProjectMemoryItem({
            id: editor.itemId,
            scope,
            projectId: null,
            category: editor.category,
            content: editor.content,
            evidence: [...retainedEvidence, ...nodeEvidence],
            pinned: previous?.pinned,
            enabled: previous?.enabled,
            origin: previous?.origin ?? 'manual',
            originKey: previous?.originKey,
            markUserEdited: true,
        });
        setEditor(null);
        setActiveBranch(null);
    };

    const centerLabel = '个人偏好';

    return (
        <section className={`project-memory-panel ${isDark ? 'is-dark' : 'is-light'}`} aria-label={tUi("个人记忆")}>
            <header className="project-memory-panel__header">
                <div className="project-memory-panel__header-left">
                    <button type="button" className="project-memory-panel__icon-button" onClick={onClose} aria-label={tUi(returnLabel)}>
                        <ArrowLeft size={17} />
                    </button>
                    <div className="project-memory-panel__title-pill">
                        <BrainCircuit size={16} />
                        <strong>{tUi("个人记忆")}</strong>
                    </div>
                    <div className="project-memory-panel__help-wrap">
                        <button type="button" className="project-memory-panel__icon-button" onClick={() => setHelpOpen((value) => !value)} aria-label={tUi("记忆说明")}>?</button>
                        {helpOpen ? (
                            <div className="project-memory-panel__help">
                                <strong>{tUi("Chat 和 Agent 都会用到个人记忆。")}</strong>
                                <p>{tUi("「用户」写身份、称呼、偏好和背景，会作为站立指令注入普通 Chat 与 Agent，不必每轮再说一遍。")}</p>
                                <span>{tUi("工作流、项目、纠正分别管做事方式、跨项目关系和不要再犯的错。聊天里说“记住……”也会写进这里。")}</span>
                            </div>
                        ) : null}
                    </div>
                    <button
                        type="button"
                        className="project-memory-panel__icon-button"
                        onClick={() => setProjectMemoryLayout(scope, layout === 'scatter' ? 'mindmap' : 'scatter')}
                        aria-label={layout === 'scatter' ? tUi("切到思维导图") : tUi("切到散射")}
                        title={layout === 'scatter' ? tUi("切到思维导图") : tUi("切到散射")}
                    >
                        {layout === 'scatter' ? <Network size={16} /> : <Shuffle size={16} />}
                    </button>
                    <button
                        type="button"
                        className={`project-memory-panel__icon-button ${auditOpen ? 'is-active' : ''}`}
                        onClick={() => setAuditOpen((value) => !value)}
                        aria-label={tUi("查看记忆使用记录与回收站")}
                        title={tUi("记忆审计")}
                    >
                        <ListChecks size={16} />
                    </button>
                </div>
            </header>

            <div
                ref={viewportRef}
                className="project-memory-panel__viewport"
                tabIndex={-1}
                onPointerDownCapture={(event) => {
                    suppressMarqueeClickRef.current = false;
                    if (event.button !== 0 || !event.ctrlKey || editor || deleteTarget || purgeTarget || auditOpen) return;
                    if ((event.target as HTMLElement).closest('button, textarea, input, select, [contenteditable="true"]')) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const viewport = event.currentTarget;
                    marqueeRef.current = {
                        pointerId: event.pointerId, x: event.clientX, y: event.clientY,
                        viewport: viewport.getBoundingClientRect(),
                        cards: Array.from(viewport.querySelectorAll<HTMLElement>('[data-memory-id]'), element => ({
                            id: element.dataset.memoryId!, rect: element.getBoundingClientRect(),
                        })),
                    };
                    suppressMarqueeClickRef.current = true;
                    viewport.focus({ preventScroll: true });
                    viewport.setPointerCapture(event.pointerId);
                    viewport.classList.add('is-selecting');
                }}
                onClickCapture={(event) => {
                    if (!suppressMarqueeClickRef.current) return;
                    suppressMarqueeClickRef.current = false;
                    event.preventDefault();
                    event.stopPropagation();
                }}
                onPointerDown={(event) => {
                    const target = event.target as HTMLElement;
                    if (event.button !== 0 && event.button !== 1) return;
                    if (target.closest('button, textarea, input, .project-memory-panel__interactive-node')) return;
                    stopInertia();
                    panSamplesRef.current = [{ t: event.timeStamp, x: event.clientX, y: event.clientY }];
                    panRef.current = {
                        pointerId: event.pointerId,
                        x: event.clientX,
                        y: event.clientY,
                        viewX: viewRef.current.x,
                        viewY: viewRef.current.y,
                        moved: false,
                    };
                    event.currentTarget.setPointerCapture(event.pointerId);
                    event.currentTarget.classList.add('is-panning');
                }}
                onPointerMove={(event) => {
                    const marquee = marqueeRef.current;
                    if (marquee?.pointerId === event.pointerId) {
                        const element = marqueeElementRef.current;
                        if (element) Object.assign(element.style, {
                            display: 'block',
                            left: `${Math.min(marquee.x, event.clientX) - marquee.viewport.left}px`,
                            top: `${Math.min(marquee.y, event.clientY) - marquee.viewport.top}px`,
                            width: `${Math.abs(event.clientX - marquee.x)}px`,
                            height: `${Math.abs(event.clientY - marquee.y)}px`,
                        });
                        return;
                    }
                    const pan = panRef.current;
                    if (!pan || pan.pointerId !== event.pointerId) return;
                    const dx = event.clientX - pan.x;
                    const dy = event.clientY - pan.y;
                    if (!pan.moved) {
                        if (Math.hypot(dx, dy) <= 3) return;
                        pan.moved = true;
                        setInteracting(true);
                    }
                    const samples = panSamplesRef.current;
                    samples.push({ t: event.timeStamp, x: event.clientX, y: event.clientY });
                    while (samples.length > 2 && event.timeStamp - samples[0].t > 100) samples.shift();
                    applyView({
                        ...viewRef.current,
                        x: pan.viewX + dx,
                        y: pan.viewY + dy,
                    });
                }}
                onPointerUp={(event) => {
                    const marquee = marqueeRef.current;
                    if (marquee?.pointerId === event.pointerId) {
                        const left = Math.min(marquee.x, event.clientX), right = Math.max(marquee.x, event.clientX);
                        const top = Math.min(marquee.y, event.clientY), bottom = Math.max(marquee.y, event.clientY);
                        if (Math.hypot(right - left, bottom - top) > 3) {
                            setSelectedMemoryIds(new Set(marquee.cards.filter(({ rect }) =>
                                rect.right >= left && rect.left <= right && rect.bottom >= top && rect.top <= bottom,
                            ).map(({ id }) => id)));
                            setBatchMode(true);
                        }
                        cancelMarquee();
                        return;
                    }
                    if (panRef.current?.pointerId !== event.pointerId) return;
                    const moved = panRef.current.moved;
                    panRef.current = null;
                    event.currentTarget.classList.remove('is-panning');
                    try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* ignore */ }
                    if (!moved) {
                        setEditor(null);
                        setHelpOpen(false);
                        setActiveBranch(null);
                    } else {
                        // 用最近 ~100ms 的指针轨迹估算松手速度；松手前停顿过久则不滑行。
                        const samples = panSamplesRef.current;
                        const first = samples[0];
                        const last = samples[samples.length - 1];
                        const dt = last && first ? last.t - first.t : 0;
                        const idle = event.timeStamp - (last?.t ?? 0);
                        if (first && last && dt > 8 && idle < 60) {
                            const vx = (last.x - first.x) / dt;
                            const vy = (last.y - first.y) / dt;
                            if (Math.hypot(vx, vy) > 0.25) {
                                startInertia(Math.max(-4, Math.min(4, vx)), Math.max(-4, Math.min(4, vy)));
                                return;
                            }
                        }
                        setInteracting(false);
                        persistView();
                        refreshGraphViewportWindow();
                    }
                }}
                onPointerCancel={(event) => {
                    cancelMarquee();
                    panRef.current = null;
                    setInteracting(false);
                    event.currentTarget.classList.remove('is-panning');
                    persistView();
                    refreshGraphViewportWindow();
                }}
                onLostPointerCapture={() => { if (marqueeRef.current) cancelMarquee(); }}
                onDoubleClick={(event) => {
                    if ((event.target as HTMLElement).closest('.project-memory-panel__interactive-node')) return;
                    resetView();
                }}
            >
                <div ref={gridRef} className="project-memory-panel__grid" aria-hidden="true" />
                <div ref={marqueeElementRef} className="project-memory-panel__marquee" aria-hidden="true" />
                <div
                    ref={worldRef}
                    className="project-memory-panel__world"
                    style={{ transform: 'translate3d(0px, 0px, 0) scale(.88)' }}
                >
                    <svg className="project-memory-panel__edges" viewBox="-1600 -1200 3200 2400" aria-hidden>
                        {renderedEdges.map((edge) => (
                            <path
                                key={edge.id}
                                ref={(element) => {
                                    if (element) edgeElementRefs.current.set(edge.id, element);
                                    else edgeElementRefs.current.delete(edge.id);
                                }}
                                className={activeBranch && edge.category === activeBranch.category && (
                                    !activeBranch.itemId || !edge.itemId || edge.itemId === activeBranch.itemId
                                ) ? 'is-active' : ''}
                                d={curvePath(edge.from, edge.to)}
                            />
                        ))}
                    </svg>

                    <div
                        className="project-memory-panel__center-node project-memory-panel__interactive-node"
                        style={{ left: graph.center.x, top: graph.center.y }}
                        title={tUi(centerLabel)}
                        onPointerDown={(event) => beginNodeDrag(event, 'center', graph.center)}
                        onPointerMove={moveNodeDrag}
                        onPointerUp={endNodeDrag}
                        onPointerCancel={endNodeDrag}
                    >
                        <small>{tUi(centerLabel)}</small>
                    </div>

                    {categories.map((definition) => {
                        const point = graph.category.get(definition.id);
                        if (!point) return null;
                        const count = visibleItems.filter((item) => item.category === definition.id).length;
                        return (
                            <div
                                key={definition.id}
                                className={`project-memory-panel__category project-memory-panel__interactive-node ${activeBranch?.category === definition.id ? 'is-active' : ''}`}
                                style={{ left: point.x, top: point.y }}
                                role="button"
                                tabIndex={0}
                                aria-label={tUi("{0}，{1} 条记忆，点击新增", definition.label, count)}
                                title={definition.id === 'user' ? tUi("身份、称呼、偏好和背景。Chat 与 Agent 都会遵守。") : undefined}
                                onPointerEnter={() => setActiveBranch({ category: definition.id })}
                                onPointerLeave={() => setActiveBranch((current) => current?.category === definition.id ? null : current)}
                                onPointerDown={(event) => beginNodeDrag(event, `category:${definition.id}`, point)}
                                onPointerMove={moveNodeDrag}
                                onPointerUp={endNodeDrag}
                                onPointerCancel={endNodeDrag}
                                onClick={() => {
                                    if (consumeSuppressedNodeClick(`category:${definition.id}`)) return;
                                    openEditor(definition.id);
                                }}
                                onKeyDown={(event) => {
                                    if (event.key !== 'Enter' && event.key !== ' ') return;
                                    event.preventDefault();
                                    openEditor(definition.id);
                                }}
                            >
                                {categoryIcon(definition.id)}
                                <strong>{tUi(definition.label)}</strong>
                                <span>{count}</span>
                                <span className="project-memory-panel__category-add"><Plus size={11} />{tUi(" 新增")}</span>
                            </div>
                        );
                    })}

                    {renderedMemoryItems.map((item) => {
                        // 分类不在当前图谱中的记忆没有坐标，跳过以免读取 undefined.x 崩溃。
                        const point = graph.memory.get(item.id);
                        if (!point || editor?.itemId === item.id) return null;
                        return (
                            <article
                                key={item.id}
                                className={`project-memory-panel__memory-card project-memory-panel__interactive-node ${item.enabled ? '' : 'is-disabled'} ${activeBranch?.itemId === item.id ? 'is-active' : ''} ${selectedMemoryIds.has(item.id) ? 'is-selected' : ''}`}
                                data-memory-id={item.id}
                                style={{ left: point.x, top: point.y }}
                                role="button"
                                tabIndex={0}
                                aria-label={tUi("记忆：{0}", displayMemoryContent(item.content))}
                                onPointerEnter={() => setActiveBranch({ category: item.category, itemId: item.id })}
                                onPointerLeave={() => setActiveBranch((current) => current?.itemId === item.id ? null : current)}
                                onPointerDown={(event) => beginNodeDrag(event, `memory:${item.id}`, point)}
                                onPointerMove={moveNodeDrag}
                                onPointerUp={endNodeDrag}
                                onPointerCancel={endNodeDrag}
                                onClick={() => {
                                    if (consumeSuppressedNodeClick(`memory:${item.id}`)) return;
                                    if (batchMode) toggleMemorySelection(item.id); else openEditor(item.category, item);
                                }}
                                onKeyDown={(event) => {
                                    if (event.key !== 'Enter' && event.key !== ' ') return;
                                    event.preventDefault();
                                    if (batchMode) toggleMemorySelection(item.id); else openEditor(item.category, item);
                                }}
                            >
                                {batchMode ? <input type="checkbox" className="project-memory-panel__select"
                                    aria-label={tUi("选择记忆：{0}", displayMemoryContent(item.content).slice(0, 40))}
                                    checked={selectedMemoryIds.has(item.id)} onChange={() => toggleMemorySelection(item.id)}
                                    onPointerDown={event => event.stopPropagation()} onClick={event => event.stopPropagation()}
                                    onKeyDown={event => event.stopPropagation()} /> : null}
                                {item.status === 'superseded' ? (
                                    <span className="project-memory-panel__memory-status is-superseded">{tUi("已被取代")}</span>
                                ) : item.status === 'expired' ? (
                                    <span className="project-memory-panel__memory-status is-expired">{tUi("已过期")}</span>
                                ) : item.status === 'candidate' || item.status === 'conflict' ? (
                                    <span className={`project-memory-panel__memory-status is-${item.status}`}>
                                        {item.status === 'conflict' ? tUi("冲突待确认") : tUi("候选记忆")}
                                    </span>
                                ) : null}
                                <p>{displayMemoryContent(item.content)}</p>
                                {item.pinned ? <Pin size={10} className="project-memory-panel__pinned" aria-label={tUi("已固定")} /> : null}
                                <div className="project-memory-panel__card-actions" onClick={(event) => event.stopPropagation()}>
                                    {item.origin === 'agent' ? <span className="project-memory-panel__agent-tag"><Sparkles size={10} /> Agent</span> : <span />}
                                    {item.useCount ? <span className="project-memory-panel__use-count">{tUi("已用 ")}{item.useCount}</span> : null}
                                    {item.status === 'candidate' || item.status === 'conflict' ? (
                                        <>
                                            <button type="button" onClick={() => confirmProjectMemoryCandidate(item.id)} aria-label={tUi("确认这条候选记忆")} title={item.status === 'conflict' ? tUi("确认并停用冲突旧记忆") : tUi("确认记忆")}><Check size={13} /></button>
                                            <button type="button" onClick={() => dismissProjectMemoryCandidate(item.id)} aria-label={tUi("忽略这条候选记忆")} title={tUi("忽略候选")}><X size={13} /></button>
                                        </>
                                    ) : null}
                                    <button type="button" onClick={() => toggleProjectMemoryPinned(item.id)} aria-label={item.pinned ? tUi("取消固定") : tUi("固定记忆")} title={item.pinned ? tUi("取消固定") : tUi("固定")}>
                                        {item.pinned ? <PinOff size={12} /> : <Pin size={12} />}
                                    </button>
                                    <button type="button" onClick={() => toggleProjectMemoryItemEnabled(item.id)} aria-label={item.enabled ? tUi("停用记忆") : tUi("启用记忆")} title={item.enabled ? tUi("停用") : tUi("启用")}>
                                        {item.enabled ? <Eye size={12} /> : <EyeOff size={12} />}
                                    </button>
                                    <button type="button" onClick={() => openEditor(item.category, item)} aria-label={tUi("编辑记忆")} title={tUi("编辑")}><Edit3 size={12} /></button>
                                    <button type="button" onClick={() => setDeleteTarget([item])} aria-label={tUi("删除记忆")} title={tUi("删除")}><Trash2 size={12} /></button>
                                </div>
                            </article>
                        );
                    })}

                    {renderedEvidenceEntries.map(({ item, source, key }) => {
                        const point = graph.evidence.get(key);
                        if (!point) return null;
                        const sourceNode = source.type === 'canvas_node' ? nodeById.get(source.sourceId) : undefined;
                        const rawThumb = source.thumbnailUrl || canvasNodeThumb(sourceNode);
                        const previewSource = rawThumb === source.thumbnailUrl ? source : { ...source, thumbnailUrl: rawThumb || undefined };
                        const thumbSize = evidenceThumbSizes[key];
                        const sourceMissing = !onInspectEvidence && ((source.type === 'canvas_node' && !sourceNode)
                            || (source.type === 'history' && !history.some((entry) => String(entry.id) === source.sourceId))
                            || (source.type === 'recipe' && !getProductionRecipe(source.sourceId))
                            || (source.type === 'production_run'
                                && !getProductionHistoryRecord(source.sourceId)
                                && getRetainedProductionRun()?.id !== source.sourceId));
                        return (
                            <button
                                type="button"
                                key={key}
                                className={`project-memory-panel__evidence project-memory-panel__interactive-node ${sourceMissing ? 'is-missing' : ''}`}
                                style={{
                                    left: point.x,
                                    top: point.y,
                                    ...(thumbSize ? { width: thumbSize.width, height: thumbSize.height } : {}),
                                }}
                                title={sourceMissing ? tUi("{0} · 来源已失效，点击移除证据", displayEvidenceLabel(source.label, false)) : displayEvidenceLabel(source.label, false)}
                                onPointerEnter={() => setActiveBranch({ category: item.category, itemId: item.id })}
                                onPointerLeave={() => setActiveBranch((current) => current?.itemId === item.id ? null : current)}
                                onPointerDown={(event) => beginNodeDrag(event, `evidence:${key}`, point)}
                                onPointerMove={moveNodeDrag}
                                onPointerUp={endNodeDrag}
                                onPointerCancel={endNodeDrag}
                                onClick={() => {
                                    if (consumeSuppressedNodeClick(`evidence:${key}`)) return;
                                    if (onInspectEvidence) { onInspectEvidence(source); return; }
                                    if (sourceMissing) {
                                        removeProjectMemoryEvidence(item.id, source.id);
                                        return;
                                    }
                                    onClose();
                                    requestAnimationFrame(() => {
                                        if (sourceNode && onFocusCanvasNode) {
                                            onFocusCanvasNode(sourceNode);
                                            return;
                                        }
                                        if (source.type === 'production_run') {
                                            openProductionCenter('history', { runId: source.sourceId });
                                        } else if (source.type === 'recipe') {
                                            openProductionCenter('recipes', { recipeId: source.sourceId });
                                        } else if (source.type === 'history') {
                                            try { sessionStorage.setItem('projectMemoryHistoryFocus', source.sourceId); } catch { /* ignore */ }
                                            openHistoryPanel();
                                            window.setTimeout(() => window.dispatchEvent(new CustomEvent('projectMemoryHistoryFocusRequested', { detail: { historyId: source.sourceId } })), 180);
                                        } else if (source.type === 'harness_chat' && source.sessionId) {
                                            void import('../../app/studioShell/studioHarnessMemory').then(module => module.openHarnessMemorySource(source.sessionId!));
                                        } else if (source.type === 'chat') {
                                            openChatPanel();
                                            window.dispatchEvent(new CustomEvent('projectMemoryChatFocusRequested', {
                                                detail: { messageId: source.sourceId, sessionId: source.sessionId },
                                            }));
                                        }
                                    });
                                }}
                            >
                                <span className="project-memory-panel__evidence-thumb">
                                    <ProjectMemoryEvidencePreview
                                        source={previewSource}
                                            onLoad={(event) => {
                                                const nextSize = getProjectMemoryEvidenceThumbSize(
                                                    event.currentTarget.naturalWidth,
                                                    event.currentTarget.naturalHeight,
                                                );
                                                setEvidenceThumbSizes((current) => {
                                                    const previous = current[key];
                                                    if (previous?.width === nextSize.width && previous.height === nextSize.height) return current;
                                                    return { ...current, [key]: nextSize };
                                                });
                                            }}
                                        />
                                </span>
                                <span className="project-memory-panel__evidence-label">
                                    {displayEvidenceLabel(source.label, sourceMissing)}
                                </span>
                            </button>
                        );
                    })}

                    {editor && activeEditorPoint ? (
                        <div
                            className="project-memory-panel__inline-editor project-memory-panel__interactive-node"
                            style={{ left: activeEditorPoint.x, top: activeEditorPoint.y }}
                            aria-label={editor.itemId ? tUi("编辑记忆") : tUi("新增记忆")}
                            onPointerDown={(event) => event.stopPropagation()}
                        >
                            <textarea
                                autoFocus
                                value={editor.content}
                                placeholder={memoryPlaceholder(editor.category)}
                                onChange={(event) => setEditor({ ...editor, content: event.target.value.slice(0, 1200) })}
                                onKeyDown={(event) => {
                                    if (event.key === 'Escape') {
                                        event.stopPropagation();
                                        setEditor(null);
                                        return;
                                    }
                                    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                                        event.preventDefault();
                                        saveEditor();
                                    }
                                }}
                            />
                            {editor.evidenceNodeIds.length > 0 ? (
                                <div className="project-memory-panel__inline-sources">
                                    {editor.evidenceNodeIds.slice(0, 4).map((sourceId) => {
                                        const sourceNode = nodeById.get(sourceId);
                                        const thumb = canvasNodeThumb(sourceNode);
                                        return (
                                            <span key={sourceId} title={canvasNodeLabel(sourceNode, sourceId)}>
                                                {thumb ? <img src={thumb} alt="" draggable={false} /> : <ImageIcon size={11} />}
                                            </span>
                                        );
                                    })}
                                    {editor.evidenceNodeIds.length > 4 ? <small>+{editor.evidenceNodeIds.length - 4}</small> : null}
                                </div>
                            ) : null}
                            <div className="project-memory-panel__inline-actions">
                                <button
                                    type="button"
                                    className={selectedNodes.length > 0 && selectedNodes.every((node) => editor.evidenceNodeIds.includes(String(node.id))) ? 'is-selected' : ''}
                                    disabled={selectedNodes.length === 0}
                                    onClick={() => {
                                        const ids = selectedNodes.map((node) => String(node.id));
                                        const allSelected = ids.length > 0 && ids.every((id) => editor.evidenceNodeIds.includes(id));
                                        setEditor({
                                            ...editor,
                                            evidenceNodeIds: allSelected
                                                ? editor.evidenceNodeIds.filter((id) => !ids.includes(id))
                                                : [...new Set([...editor.evidenceNodeIds, ...ids])],
                                        });
                                    }}
                                    aria-label={selectedNodes.length ? tUi("关联当前选中的 {0} 个画布节点", selectedNodes.length) : tUi("返回画布选择素材后可关联")}
                                    title={selectedNodes.length ? tUi("关联当前选中的 {0} 个画布节点", selectedNodes.length) : tUi("返回画布选择素材后可关联")}
                                >
                                    <ImagePlus size={15} />
                                    {editor.evidenceNodeIds.length ? <span>{editor.evidenceNodeIds.length}</span> : null}
                                </button>
                                <button type="button" onClick={() => setEditor(null)} aria-label={tUi("取消")} title={tUi("取消")}><X size={16} /></button>
                                <button type="button" className="is-confirm" disabled={!editor.content.trim()} onClick={saveEditor} aria-label={tUi("保存")} title={tUi("保存（Ctrl+Enter）")}><Check size={17} /></button>
                            </div>
                        </div>
                    ) : null}
                </div>

                <div className="project-memory-panel__zoom-controls">
                    <button type="button" onClick={() => applyView({ ...viewRef.current, zoom: Math.min(1.6, viewRef.current.zoom + 0.1) })} aria-label={tUi("放大")}><Plus size={15} /></button>
                    <button type="button" onClick={() => applyView({ ...viewRef.current, zoom: Math.max(0.35, viewRef.current.zoom - 0.1) })} aria-label={tUi("缩小")}><Minus size={15} /></button>
                    <button type="button" onClick={() => resetView()} aria-label={tUi("复位")}><Maximize2 size={14} /></button>
                    <span ref={zoomLabelRef}>{Math.round(viewRef.current.zoom * 100)}%</span>
                </div>

                {visibleItems.length === 0 ? (
                    <div className="project-memory-panel__empty">
                        <BrainCircuit size={20} />
                        <strong>{tUi("还没有个人记忆")}</strong>
                        <span>{tUi("点击「用户」旁的“+”，或在对话里说“记住……”；Chat 和 Agent 都会遵守。")}</span>
                    </div>
                ) : null}
            </div>

            {auditOpen ? (
                <aside className="project-memory-panel__audit" aria-label={tUi("记忆审计")}>
                    <header>
                        <div>
                            <ListChecks size={16} />
                            <strong>{tUi("记忆审计")}</strong>
                        </div>
                        <button type="button" onClick={() => setAuditOpen(false)} aria-label={tUi("关闭记忆审计")}><X size={15} /></button>
                    </header>
                    <div className="project-memory-panel__audit-tabs" role="tablist">
                        <button type="button" role="tab" aria-selected={auditTab === 'usage'} className={auditTab === 'usage' ? 'is-active' : ''} onClick={() => setAuditTab('usage')}>
                            {tUi("实际使用 ")}<span>{usageRecords.length}</span>
                        </button>
                        <button type="button" role="tab" aria-selected={auditTab === 'trash'} className={auditTab === 'trash' ? 'is-active' : ''} onClick={() => setAuditTab('trash')}>
                            {tUi("回收站 ")}<span>{deletedItems.length}</span>
                        </button>
                    </div>
                    {batchActions(auditTab === 'usage' ? usageItems : deletedItems, auditTab === 'trash')}
                    <div className="project-memory-panel__audit-list rh-scroll-minimal">
                        {auditTab === 'usage' ? (
                            usageRecords.length ? usageRecords.map((record) => {
                                const memory = memoryById.get(record.memoryId);
                                return (
                                    <article key={record.id} className={record.runId && record.runId === latestUsageRunId ? 'is-latest-run' : ''}>
                                        <div className="project-memory-panel__audit-row">
                                            {batchMode && memory ? <input type="checkbox" className="project-memory-panel__select"
                                                aria-label={tUi("选择记忆：{0}", displayMemoryContent(memory.content).slice(0, 40))}
                                                checked={selectedMemoryIds.has(memory.id)} onChange={() => toggleMemorySelection(memory.id)} /> : null}
                                            <span>{record.agent === 'local-skill' ? 'Local Skill' : 'Canvas Agent'}</span>
                                            {record.runId && record.runId === latestUsageRunId ? <em>{tUi("本次任务")}</em> : null}
                                            <time>{new Date(record.usedAt).toLocaleString()}</time>
                                            {memory ? <button type="button" className="project-memory-panel__audit-delete" aria-label={tUi("删除这条记忆")} title={tUi("删除记忆")}
                                                onClick={() => setDeleteTarget([memory])}><Trash2 size={13} /></button> : null}
                                        </div>
                                        <p>{record.memoryContent || memory?.content || tUi("该记忆已被永久清理")}</p>
                                        {record.reason ? <small>{tUi("使用原因：")}{record.reason}</small> : null}
                                        {record.runId ? <code title={record.runId}>run · {record.runId.slice(-10)}</code> : null}
                                    </article>
                                );
                            }) : <div className="project-memory-panel__audit-empty">{tUi("Agent 实际采用记忆后，会在这里记录使用原因和任务。")}</div>
                        ) : (
                            deletedItems.length ? deletedItems.map((item) => {
                                const days = Math.max(0, Math.ceil(((item.restoreUntil ?? Date.now()) - Date.now()) / 86_400_000));
                                return (
                                    <article key={item.id}>
                                        <div className="project-memory-panel__audit-row">
                                            {batchMode ? <input type="checkbox" className="project-memory-panel__select"
                                                aria-label={tUi("选择回收站记忆：{0}", displayMemoryContent(item.content).slice(0, 40))}
                                                checked={selectedMemoryIds.has(item.id)} onChange={() => toggleMemorySelection(item.id)} /> : null}
                                            <span>{categories.find((entry) => entry.id === item.category)?.label || item.category}</span>
                                            <time>{days}{tUi(" 天内可恢复")}</time>
                                        </div>
                                        <p>{displayMemoryContent(item.content)}</p>
                                        <div className="project-memory-panel__audit-actions">
                                            <button type="button" className="project-memory-panel__restore" onClick={() => restoreProjectMemoryItem(item.id)}>
                                                <RotateCcw size={12} />{tUi(" 恢复记忆")}</button>
                                            <button type="button" className="project-memory-panel__purge" onClick={() => setPurgeTarget([item])}>
                                                <Trash2 size={12} />{tUi(" 删除")}</button>
                                        </div>
                                    </article>
                                );
                            }) : <div className="project-memory-panel__audit-empty">{tUi("回收站为空。遗忘的记忆会保留 30 天。")}</div>
                        )}
                    </div>
                </aside>
            ) : null}

            {deleteTarget ? (
                <div className="project-memory-panel__confirm" role="dialog" aria-modal="true" aria-label={tUi("删除记忆")}>
                    <div>
                        <Trash2 size={18} />
                        <strong>{deleteTarget.length === 1 ? tUi("删除这条记忆？") : tUi("删除选中的 {0} 条记忆？", deleteTarget.length)}</strong>
                        <p>{deleteTarget.slice(0, 3).map(item => displayMemoryContent(item.content)).join('\n')}</p>
                        <span>{tUi("记忆会进入回收站并保留 30 天，不会删除画布节点或素材文件。")}</span>
                        <footer>
                            <button type="button" onClick={() => setDeleteTarget(null)}>{tUi("取消")}</button>
                            <button type="button" className="is-danger" onClick={() => {
                                removeProjectMemoryItems(deleteTarget.map(item => item.id));
                                setSelectedMemoryIds(new Set());
                                if (deleteTarget.some(item => item.id === editor?.itemId)) setEditor(null);
                                setDeleteTarget(null);
                            }}>{tUi("删除")}</button>
                        </footer>
                    </div>
                </div>
            ) : null}

            {purgeTarget ? (
                <div className="project-memory-panel__confirm" role="dialog" aria-modal="true" aria-label={tUi("永久删除记忆")}>
                    <div>
                        <Trash2 size={18} />
                        <strong>{purgeTarget.length === 1 ? tUi("永久删除这条记忆？") : tUi("永久删除选中的 {0} 条记忆？", purgeTarget.length)}</strong>
                        <p>{purgeTarget.slice(0, 3).map(item => displayMemoryContent(item.content)).join('\n')}</p>
                        <span>{tUi("将从回收站彻底移除，无法再恢复。不会删除画布节点或素材文件。")}</span>
                        <footer>
                            <button type="button" onClick={() => setPurgeTarget(null)}>{tUi("取消")}</button>
                            <button type="button" className="is-danger" onClick={() => {
                                purgeProjectMemoryItems(purgeTarget.map(item => item.id));
                                setSelectedMemoryIds(new Set());
                                setPurgeTarget(null);
                            }}>{tUi("永久删除")}</button>
                        </footer>
                    </div>
                </div>
            ) : null}
        </section>
    );
}

export default CanvasProjectMemoryPanel;
