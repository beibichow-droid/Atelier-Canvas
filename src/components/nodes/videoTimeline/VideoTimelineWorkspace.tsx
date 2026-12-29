import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Download, Film, Loader2, Magnet, MinusCircle, Plus, PlusCircle, Redo2, Scissors, StepBack, StepForward, Trash2, Undo2, Volume2, VolumeX, X } from 'lucide-react';
import type { CanvasNode } from '../../../types';
import { showAppToast } from '../../../utils/appToastBridge';
import { formatTimelineTime } from './timelineMath';
import { applyButtonZoom } from './timelineViewport';
import { TimelineSmoothSlider } from './TimelineSmoothSlider';
import {
    TIMELINE_ASSET_DND,
    buildTimelineSource,
    listVideoTimelineCanvasAssets,
} from './VideoTimelineCanvasPicker';
import type { VideoTimelineClip, VideoTimelineSource } from './types';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


type AssetTab = 'imported' | 'canvas';
type AssetFilter = 'all' | 'image' | 'video' | 'audio';

const ASSET_MIN = 240;
const ASSET_MAX = 520;
const WORK_MIN = 218;
const WORK_MAX = 320;

interface VideoTimelineWorkspaceProps {
    open: boolean;
    pickingCanvas?: boolean;
    title: string;
    targetNodeId: string;
    nodes: CanvasNode[];
    sources: VideoTimelineSource[];
    clips: VideoTimelineClip[];
    duration: number;
    pixelsPerSecond: number;
    minPixelsPerSecond: number;
    maxPixelsPerSecond: number;
    canSplit: boolean;
    canTrimStart?: boolean;
    canTrimEnd?: boolean;
    canDelete: boolean;
    canUndo: boolean;
    canRedo: boolean;
    onUndo: () => void;
    onRedo: () => void;
    snapEnabled: boolean;
    muted: boolean;
    exporting: boolean;
    preview: ReactNode;
    track: ReactNode;
    onClose: () => void;
    onExport: () => void;
    onSplit: () => void;
    onTrimStart: () => void;
    onTrimEnd: () => void;
    onDelete: () => void;
    onToggleSnap: () => void;
    onToggleMuted: () => void;
    onZoom: (pixelsPerSecond: number) => void;
    onAddFile: () => void;
    onDropFile: (file: File) => void;
    importing: boolean;
    onPickCanvas: () => void;
    onAddSource: (source: VideoTimelineSource) => void;
    onPreviewFullscreen?: (toggle: () => void) => void;
}

function findNodeRoot(nodeId: string): HTMLElement | null {
    return document.querySelector<HTMLElement>(`.node-wrapper[data-node-id="${nodeId}"]`);
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}


export function VideoTimelineWorkspace({
    open,
    pickingCanvas = false,
    title,
    targetNodeId,
    nodes,
    sources,
    clips,
    duration,
    pixelsPerSecond,
    minPixelsPerSecond,
    maxPixelsPerSecond,
    canSplit,
    canTrimStart = false,
    canTrimEnd = false,
    canDelete,
    canUndo,
    canRedo,
    onUndo,
    onRedo,
    snapEnabled,
    muted,
    exporting,
    preview,
    track,
    onClose,
    onExport,
    onSplit,
    onTrimStart,
    onTrimEnd,
    onDelete,
    onToggleSnap,
    onToggleMuted,
    onZoom,
    onAddFile,
    onDropFile,
    importing,
    onPickCanvas,
    onAddSource,
    onPreviewFullscreen,
}: VideoTimelineWorkspaceProps) {
    useUiLanguage();
    const previewShellRef = useRef<HTMLElement | null>(null);
    const dialogRef = useRef<HTMLDivElement | null>(null);
    const workspaceRef = useRef<HTMLElement | null>(null);
    const resizeCleanupRef = useRef<(() => void) | null>(null);
    const [tab, setTab] = useState<AssetTab>('canvas');
    const [filter, setFilter] = useState<AssetFilter>('all');
    const panelRef = useRef<HTMLElement | null>(null);
    const [panelWidth, setPanelWidth] = useState(360);
    const [assetsCollapsed, setAssetsCollapsed] = useState(false);
    const [fileDragOver, setFileDragOver] = useState(false);
    const [workspaceHeight, setWorkspaceHeight] = useState(WORK_MIN);
    const [resizingPanel, setResizingPanel] = useState(false);
    const [resizingWorkspace, setResizingWorkspace] = useState(false);
    const [browserFullscreen, setBrowserFullscreen] = useState(false);
    const [immersive, setImmersive] = useState(false);
    const [addingId, setAddingId] = useState<string | null>(null);
    const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
    const [workspaceWidth, setWorkspaceWidth] = useState(window.innerWidth);
    const panelMin = workspaceWidth <= 700 ? 200 : ASSET_MIN;
    const panelMax = Math.max(panelMin, Math.min(ASSET_MAX, workspaceWidth * 0.42));
    const visiblePanelWidth = clamp(panelWidth, panelMin, panelMax);
    const addedSourceIds = useMemo(() => new Set(clips.map((clip) => clip.sourceId)), [clips]);
    const addedNodeIds = useMemo(
        () => new Set(sources.filter((source) => addedSourceIds.has(source.id)).map((source) => source.sourceNodeId).filter(Boolean)),
        [addedSourceIds, sources],
    );
    const canvasAssets = useMemo(
        () => listVideoTimelineCanvasAssets(nodes, targetNodeId),
        [nodes, targetNodeId],
    );

    useLayoutEffect(() => {
        if (!open) return;
        const nodeRoot = findNodeRoot(targetNodeId);
        setPortalTarget(nodeRoot?.closest<HTMLElement>('.app-canvas-viewport')
            ?? nodeRoot?.closest<HTMLElement>('[data-canvas-container]')
            ?? document.body);
    }, [open, targetNodeId]);

    useLayoutEffect(() => {
        if (!portalTarget) return;
        const measure = () => setWorkspaceWidth(portalTarget.getBoundingClientRect().width);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(portalTarget);
        return () => observer.disconnect();
    }, [portalTarget]);

    useLayoutEffect(() => {
        if (panelRef.current && !resizingPanel) panelRef.current.style.width = `${visiblePanelWidth}px`;
    }, [visiblePanelWidth, resizingPanel]);

    useLayoutEffect(() => {
        if (workspaceRef.current && !resizingWorkspace) workspaceRef.current.style.height = `${workspaceHeight}px`;
    }, [resizingWorkspace, workspaceHeight]);

    useEffect(() => () => resizeCleanupRef.current?.(), []);

    useEffect(() => {
        if (!open || pickingCanvas || !portalTarget) return;
        const previousFocus = document.activeElement as HTMLElement | null;
        const previousOverflow = document.body.style.overflow;
        if (portalTarget === document.body) document.body.style.overflow = 'hidden';
        dialogRef.current?.focus({ preventScroll: true });
        return () => {
            if (portalTarget === document.body) document.body.style.overflow = previousOverflow;
            previousFocus?.focus({ preventScroll: true });
        };
    }, [open, pickingCanvas, portalTarget]);

    useEffect(() => {
        if (!open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || pickingCanvas || document.querySelector('[data-timeline-clip-menu]')) return;
            event.preventDefault();
            event.stopPropagation();
            if (document.fullscreenElement) {
                void document.exitFullscreen();
                return;
            }
            if (immersive) {
                setImmersive(false);
                return;
            }
            onClose();
        };
        window.addEventListener('keydown', onKeyDown, true);
        return () => window.removeEventListener('keydown', onKeyDown, true);
    }, [immersive, onClose, open, pickingCanvas]);

    useEffect(() => {
        if (!open) return;
        const sync = () => setBrowserFullscreen(Boolean(previewShellRef.current && document.fullscreenElement === previewShellRef.current));
        sync();
        document.addEventListener('fullscreenchange', sync);
        return () => document.removeEventListener('fullscreenchange', sync);
    }, [open, portalTarget]);

    const togglePreviewFullscreen = useCallback(async () => {
        const el = previewShellRef.current;
        if (!el) return;
        setImmersive(false);
        try {
            if (document.fullscreenElement === el) {
                await document.exitFullscreen();
                return;
            }
            if (document.fullscreenElement) await document.exitFullscreen();
            await el.requestFullscreen();
        } catch {
            setImmersive((current) => !current);
        }
    }, []);

    useEffect(() => {
        onPreviewFullscreen?.(togglePreviewFullscreen);
    }, [onPreviewFullscreen, togglePreviewFullscreen]);

    const startAxisResize = (
        event: ReactPointerEvent<HTMLButtonElement>,
        axis: 'x' | 'y',
        current: number,
        min: number,
        max: number,
        apply: (next: number) => void,
        commit: (next: number) => void,
    ) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.stopPropagation();
        const start = axis === 'x' ? event.clientX : event.clientY;
        const pointerId = event.pointerId;
        const handle = event.currentTarget;
        let next = current;
        resizeCleanupRef.current?.();
        handle.setPointerCapture(pointerId);
        handle.dataset.resizing = 'true';
        if (axis === 'x') {
            if (panelRef.current) panelRef.current.style.width = `${current}px`;
            setResizingPanel(true);
        } else {
            if (workspaceRef.current) workspaceRef.current.style.height = `${current}px`;
            setResizingWorkspace(true);
        }
        const onMove = (moveEvent: PointerEvent) => {
            if (moveEvent.pointerId !== pointerId) return;
            const delta = axis === 'x' ? moveEvent.clientX - start : start - moveEvent.clientY;
            next = clamp(current + delta, min, max);
            apply(next);
            handle.setAttribute('aria-valuenow', String(next));
        };
        const onUp = (upEvent: PointerEvent) => {
            if (upEvent.pointerId !== pointerId) return;
            resizeCleanupRef.current?.();
            resizeCleanupRef.current = null;
            delete handle.dataset.resizing;
            if (axis === 'x') setResizingPanel(false);
            else setResizingWorkspace(false);
            commit(next);
        };
        window.addEventListener('pointermove', onMove);
        window.addEventListener('pointerup', onUp);
        window.addEventListener('pointercancel', onUp);
        resizeCleanupRef.current = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
            window.removeEventListener('pointercancel', onUp);
            if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
        };
    };

    const addCanvasAsset = async (nodeId: string) => {
        const node = nodes.find((item) => item.id === nodeId);
        if (!node || addingId) return;
        const existing = sources.find((source) => source.sourceNodeId === nodeId);
        if (existing) {
            onAddSource(existing);
            return;
        }
        setAddingId(nodeId);
        try {
            onAddSource(await buildTimelineSource(node, findNodeRoot(nodeId)));
        } catch (error) {
            showAppToast('error', error instanceof Error ? error.message : '无法添加这个素材', 2600);
        } finally {
            setAddingId(null);
        }
    };

    const blockCanvasFileDrop = (event: DragEvent<HTMLDivElement>) => {
        if (!Array.from(event.dataTransfer.types).includes('Files')) return;
        event.preventDefault();
        event.stopPropagation();
        const overPanel = Boolean(panelRef.current?.contains(event.target as Node));
        event.dataTransfer.dropEffect = overPanel && !importing ? 'copy' : 'none';
        setFileDragOver(overPanel && event.type !== 'drop');
        if (event.type === 'drop' && overPanel && !importing) {
            const file = event.dataTransfer.files[0];
            if (file) {
                setTab('imported');
                onDropFile(file);
            }
        }
    };

    if (!open || !portalTarget) return null;

    const imported = sources.map((source) => ({
        id: source.id,
        nodeId: source.sourceNodeId || source.id,
        name: source.fileName,
        posterUrl: source.posterUrl,
        duration: source.duration,
        kind: source.kind === 'image' ? 'image' as const : 'video' as const,
    }));
    const rawCards = tab === 'canvas' ? canvasAssets.map((card) => ({ ...card, id: undefined })) : imported;
    const cards = rawCards.filter((card) => filter === 'all' || card.kind === filter);
    const fullscreen = immersive || browserFullscreen;

    return createPortal(
        <div
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="video-timeline-workspace-title"
            tabIndex={-1}
            data-video-timeline-workspace
            data-video-timeline-interactive
            data-theme="dark"
            className={`video-timeline-workspace nodrag nopan nowheel ${portalTarget !== document.body ? 'is-canvas-contained' : ''} ${workspaceWidth <= 700 ? 'is-narrow' : ''} ${pickingCanvas ? 'is-picking' : ''} ${fullscreen ? 'is-immersive' : ''}`}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onKeyDown={(event) => {
                if (event.key !== 'Tab') return;
                const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), [tabindex="0"], input, select'))
                    .filter((element) => element.getClientRects().length > 0);
                const first = focusable[0];
                const last = focusable[focusable.length - 1];
                if (event.shiftKey && (document.activeElement === first || document.activeElement === dialogRef.current)) {
                    event.preventDefault();
                    last?.focus();
                } else if (!event.shiftKey && document.activeElement === last) {
                    event.preventDefault();
                    first?.focus();
                }
            }}
            onDragEnterCapture={blockCanvasFileDrop}
            onDragOverCapture={blockCanvasFileDrop}
            onDropCapture={blockCanvasFileDrop}
            onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node)) setFileDragOver(false);
            }}
        >
            <header className="tls-header">
                <h2 id="video-timeline-workspace-title" className="tls-header-title">{title || tUi("时间线")}</h2>
                <div className="tls-toolbar-group">
                    <button type="button" className="tls-export" onClick={onExport} disabled={exporting || duration <= 0}>
                        {exporting ? <Loader2 size={16} className="animate-spin" /> : <Download size={16} />}
                        {tUi("导出")}</button>
                    <button
                        type="button"
                        className="tls-control tls-header-close"
                        aria-label={tUi("关闭")}
                        onClick={(event) => { event.stopPropagation(); onClose(); }}
                        onPointerDown={(event) => event.stopPropagation()}
                    >
                        <X size={16} />
                    </button>
                </div>
            </header>

            <div className="tls-body">
                <div className="tls-top">
                    <aside
                        ref={panelRef}
                        className={`tls-asset-panel ${assetsCollapsed ? 'is-collapsed' : ''}`}
                        data-resizing={resizingPanel ? 'true' : undefined}
                        data-drag-over={fileDragOver || undefined}
                        aria-label={tUi("素材库")}
                    >
                        <div className="tls-asset-tabs" role="tablist" aria-label={tUi("素材来源")}>
                            <button type="button" role="tab" aria-selected={tab === 'imported'} className={tab === 'imported' ? 'is-active' : ''} onClick={() => setTab('imported')}>{tUi("已导入资产")}</button>
                            <button type="button" role="tab" aria-selected={tab === 'canvas'} className={tab === 'canvas' ? 'is-active' : ''} onClick={() => setTab('canvas')}>{tUi("画布资产")}</button>
                        </div>
                        <div className="tls-asset-filters">
                            {(['all', 'image', 'video', 'audio'] as const).map((item) => (
                                <button key={item} type="button" aria-pressed={filter === item} className={filter === item ? 'is-active' : ''} onClick={() => setFilter(item)}>
                                    {item === 'all' ? tUi("全部") : item === 'image' ? tUi("图片") : item === 'video' ? tUi("视频") : tUi("音频")}
                                </button>
                            ))}
                            <button type="button" className="tls-asset-import" onClick={() => { setTab('imported'); onAddFile(); }} disabled={importing}>
                                {importing ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
                                {tUi("导入")}</button>
                        </div>
                        <div className="tls-asset-scroll">
                            {cards.length === 0 ? (
                                <div className="tls-asset-empty">
                                    {importing ? tUi("正在导入…") : filter !== 'all' ? tUi("暂无此类素材") : tab === 'imported' ? (
                                        <button type="button" onClick={onAddFile}>{tUi("将文件拖至此处添加")}</button>
                                    ) : tUi("没有可添加的画布资源。")}
                                </div>
                            ) : (
                                <div className="tls-asset-grid">
                                    {cards.map((card) => (
                                        <button
                                            key={`${card.kind}-${card.id || card.nodeId}-${card.name}`}
                                            type="button"
                                            draggable
                                            aria-label={tUi("添加 {0} 到时间线", card.name)}
                                            title={card.name}
                                            className={`tls-asset ${(tab === 'canvas' ? addedNodeIds.has(card.nodeId) : card.id && addedSourceIds.has(card.id)) ? 'is-added' : ''}`}
                                            disabled={Boolean(addingId)}
                                            onClick={() => {
                                                if (tab === 'canvas') void addCanvasAsset(card.nodeId);
                                                else {
                                                    const source = sources.find((item) => item.id === card.id);
                                                    if (source) onAddSource(source);
                                                }
                                            }}
                                            onDragStart={(event) => {
                                                event.dataTransfer.setData(TIMELINE_ASSET_DND, card.id || card.nodeId);
                                                event.dataTransfer.effectAllowed = 'copy';
                                            }}
                                        >
                                            {(tab === 'canvas' ? addedNodeIds.has(card.nodeId) : card.id && addedSourceIds.has(card.id)) ? <em className="tls-asset__badge">{tUi("已添加")}</em> : null}
                                            <span className="tls-asset__thumb">
                                                {card.posterUrl ? <img src={card.posterUrl} alt="" draggable={false} loading="lazy" /> : <Film size={24} />}
                                            </span>
                                            <small>{formatTimelineTime(card.duration ?? 0)}</small>
                                            <span className="tls-asset__add" aria-hidden>{addingId === card.nodeId ? <Loader2 size={16} className="animate-spin" /> : <PlusCircle size={16} />}</span>
                                        </button>
                                    ))}
                                </div>
                            )}
                        </div>
                        <button type="button" className="tls-asset-collapse" aria-label={tUi("隐藏资产库")} title={tUi("隐藏资产库")} onClick={() => setAssetsCollapsed(true)}><ChevronLeft size={14} /></button>
                        <button
                            type="button"
                            className="tls-asset-resize"
                            role="separator"
                            aria-label={tUi("调整素材面板宽度")}
                            aria-orientation="vertical"
                            aria-valuemin={panelMin}
                            aria-valuemax={panelMax}
                            aria-valuenow={visiblePanelWidth}
                            onKeyDown={(event) => {
                                const next = event.key === 'ArrowLeft' ? visiblePanelWidth - 16 : event.key === 'ArrowRight' ? visiblePanelWidth + 16 : event.key === 'Home' ? panelMin : event.key === 'End' ? panelMax : null;
                                if (next == null) return;
                                event.preventDefault();
                                setPanelWidth(clamp(next, panelMin, panelMax));
                            }}
                            onPointerDown={(event) => startAxisResize(
                                event,
                                'x',
                                panelRef.current?.getBoundingClientRect().width ?? visiblePanelWidth,
                                panelMin,
                                panelMax,
                                (next) => {
                                    if (panelRef.current) panelRef.current.style.width = `${next}px`;
                                },
                                setPanelWidth,
                            )}
                        />
                    </aside>

                    <section
                        ref={previewShellRef}
                        className="tls-preview-shell"
                        data-browser-fullscreen={fullscreen ? 'true' : undefined}
                        aria-label={tUi("时间线预览")}
                    >
                        {assetsCollapsed ? <button type="button" className="tls-asset-expand" aria-label={tUi("展示资产库")} title={tUi("展示资产库")} onClick={() => setAssetsCollapsed(false)}><ChevronRight size={14} /></button> : null}
                        {preview}
                    </section>
                </div>

                <section
                    ref={workspaceRef}
                    className="tls-workspace"
                    tabIndex={-1}
                >
                    <button
                        type="button"
                        className="tls-workspace-resize"
                        role="separator"
                        aria-label={tUi("调整时间线高度")}
                        aria-orientation="horizontal"
                        aria-valuemin={WORK_MIN}
                        aria-valuemax={WORK_MAX}
                        aria-valuenow={workspaceHeight}
                        data-resizing={resizingWorkspace ? 'true' : undefined}
                        onKeyDown={(event) => {
                            const next = event.key === 'ArrowUp'
                                ? workspaceHeight + 8
                                : event.key === 'ArrowDown'
                                    ? workspaceHeight - 8
                                    : event.key === 'Home'
                                        ? WORK_MIN
                                        : event.key === 'End'
                                            ? WORK_MAX
                                            : null;
                            if (next == null) return;
                            event.preventDefault();
                            const clamped = clamp(next, WORK_MIN, WORK_MAX);
                            if (workspaceRef.current) workspaceRef.current.style.height = `${clamped}px`;
                            setWorkspaceHeight(clamped);
                        }}
                        onPointerDown={(event) => startAxisResize(
                            event,
                            'y',
                            workspaceHeight,
                            WORK_MIN,
                            WORK_MAX,
                            (next) => {
                                if (workspaceRef.current) workspaceRef.current.style.height = `${next}px`;
                            },
                            setWorkspaceHeight,
                        )}
                    />
                    <div className="tls-toolbar" role="toolbar" aria-label={tUi("时间线编辑工具")}>
                        <div className="tls-toolbar-group">
                            <button type="button" className="tls-control" disabled={!canUndo} aria-label={tUi("撤销")} title={tUi("撤销（Ctrl+Z）")} onClick={onUndo}>
                                <Undo2 size={16} />
                            </button>
                            <button type="button" className="tls-control" disabled={!canRedo} aria-label={tUi("重做")} title={tUi("重做（Ctrl+Shift+Z）")} onClick={onRedo}>
                                <Redo2 size={16} />
                            </button>
                            <span className="tls-toolbar-divider" />
                            <button type="button" className="tls-control" disabled={!canSplit} aria-label={tUi("分割")} title={tUi("分割（Ctrl+B）")} onClick={onSplit}>
                                <Scissors size={16} />
                            </button>
                            <button type="button" className="tls-control" disabled={!canTrimStart} aria-label={tUi("向左剪裁")} title={tUi("左裁 / 入点（Q）")} onClick={onTrimStart}>
                                <StepBack size={16} />
                            </button>
                            <button type="button" className="tls-control" disabled={!canTrimEnd} aria-label={tUi("向右剪裁")} title={tUi("右裁 / 出点（W）")} onClick={onTrimEnd}>
                                <StepForward size={16} />
                            </button>
                            <button type="button" className="tls-control" disabled={!canDelete} aria-label={tUi("删除片段")} title={tUi("删除")} onClick={onDelete}>
                                <Trash2 size={16} />
                            </button>
                        </div>
                        <div className="tls-toolbar-group" role="group" aria-label={tUi("时间线视图")}>
                            <button
                                type="button"
                                className="tls-control tls-control-snap"
                                aria-pressed={snapEnabled}
                                aria-label={tUi("自动吸附")}
                                title={snapEnabled ? tUi("吸附开（N）") : tUi("吸附关（N）")}
                                onClick={onToggleSnap}
                            >
                                <Magnet size={16} />
                            </button>
                            <div className="tls-zoom-controls">
                                <button
                                    type="button"
                                    className="tls-control"
                                    aria-label={tUi("缩小")}
                                    disabled={pixelsPerSecond <= minPixelsPerSecond}
                                    onClick={() => onZoom(applyButtonZoom(pixelsPerSecond, 'out', minPixelsPerSecond, maxPixelsPerSecond))}
                                >
                                    <MinusCircle size={14} />
                                </button>
                                <TimelineSmoothSlider
                                    className="tls-zoom-slider"
                                    min={minPixelsPerSecond}
                                    max={maxPixelsPerSecond}
                                    step={0.1}
                                    value={pixelsPerSecond}
                                    ariaLabel={tUi("时间线缩放")}
                                    onChange={onZoom}
                                />
                                <button
                                    type="button"
                                    className="tls-control"
                                    aria-label={tUi("放大")}
                                    disabled={pixelsPerSecond >= maxPixelsPerSecond}
                                    onClick={() => onZoom(applyButtonZoom(pixelsPerSecond, 'in', minPixelsPerSecond, maxPixelsPerSecond))}
                                >
                                    <PlusCircle size={14} />
                                </button>
                            </div>
                        </div>
                    </div>
                    <div className="tls-track-host">
                        <div className="tls-track-gutter">
                            <button
                                type="button"
                                className="tls-track-gutter__lock"
                                aria-label={muted ? tUi("开启主轨原声") : tUi("静音主轨")}
                                title={muted ? tUi("取消静音") : tUi("静音")}
                                onClick={onToggleMuted}
                            >
                                {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                            </button>
                        </div>
                        <div className="tls-track-canvas">{track}</div>
                    </div>
                </section>
            </div>
        </div>,
        portalTarget,
    );
}
