/**
 * 画布节点画廊 — 缩略图列表、筛选、分页、悬停侧栏预览、点击跳转节点。
 *
 * 交互对齐节点定位源码：header → list → pagination → search → tabs，
 * 每页 20、子序列搜索、点行定位不关面板。
 * 视觉对齐当前画布浮层（素材库胶囊筛选 / 左下坞圆角卡）。
 *
 * 缩略图对齐画布轻壳：useCanvasNodeThumbSrc → convertFileSrc / thumbnails preview，
 * 只绑 <img>，禁止 <video> / blob 整段进 JS 堆。
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    ChevronLeft,
    ChevronRight,
    ChevronsLeft,
    ChevronsRight,
    Clapperboard,
    FileText,
    Globe,
    Image as ImageIcon,
    Music,
    Search,
    Video,
    X,
} from 'lucide-react';
import type { CanvasNode } from '../../types';
import {
    buildNavigatorGalleryEntries,
    getCanvasNodeDisplayLabel,
    getCanvasNodeFilterCategory,
    getCanvasNodeTextPreview,
    getCanvasNodeTypeTag,
    getCollapsedGroupDisplayLabel,
    getCollapsedGroupNavigatorSubtitle,
    getNavigatorGalleryEntryId,
    matchNavigatorGalleryEntry,
    NAVIGATOR_FILTER_CHIPS,
    type NavigatorGalleryEntry,
    type NavigatorNodeFilterCategory,
} from '../../utils/canvasMinimapUtils';
import type { NodeGroup } from '../../types';
import { useCanvasNodeThumbSrc } from '../../hooks/useCanvasNodeThumbSrc';
import { getCanvasImageLoadingProps } from '../../utils/canvasImageDecodePriority';
import { acceptCanvasLightShellDisplayUrl } from '../../utils/canvasDisplayLoadPolicy';
import { contentStore } from '../../utils/contentStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const PAGE_SIZE = 20;
const PAGE_STEP = 4;
const PAGE_LOCK_MS = 80;
const HOVER_PREVIEW_GAP = 8;
const HOVER_PREVIEW_MAX = 152;
const HOVER_PREVIEW_MIN = 76;
const HOVER_TEXT_WIDTH = 240;
const GALLERY_PANEL_WIDTH = 248;

function parseMediaSizeLabel(label: string): { w: number; h: number } | null {
    const m = String(label || '').match(/(\d+)\s*[×x*]\s*(\d+)/i);
    if (!m) return null;
    const w = Number(m[1]);
    const h = Number(m[2]);
    if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) return null;
    return { w, h };
}

/** 按节点真实宽高比计算悬停预览框（横图横显、竖图竖显） */
function getHoverPreviewSize(node: CanvasNode): { width: number; height: number } {
    const st = (node.settings || {}) as Record<string, unknown>;
    let w = 0;
    let h = 0;
    for (const key of ['previewActualSize', 'imageSize', 'previewSize'] as const) {
        const parsed = parseMediaSizeLabel(String(st[key] || ''));
        if (parsed) {
            w = parsed.w;
            h = parsed.h;
            break;
        }
    }
    if (w <= 0 || h <= 0) {
        w = Number.isFinite(node.width) && (node.width ?? 0) > 0 ? (node.width as number) : 320;
        h = Number.isFinite(node.height) && (node.height ?? 0) > 0 ? (node.height as number) : 200;
    }

    const ratio = w / h;
    if (ratio >= 1) {
        const width = HOVER_PREVIEW_MAX;
        const height = Math.max(HOVER_PREVIEW_MIN, Math.round(HOVER_PREVIEW_MAX / ratio));
        return { width, height };
    }
    const height = HOVER_PREVIEW_MAX;
    const width = Math.max(HOVER_PREVIEW_MIN, Math.round(HOVER_PREVIEW_MAX * ratio));
    return { width, height };
}

interface CanvasNavigatorNodeGalleryProps {
    nodes: CanvasNode[];
    groups: NodeGroup[];
    isDark: boolean;
    onClose: () => void;
    onNodeFocus?: (node: CanvasNode) => void;
    onGroupFocus?: (group: NodeGroup) => void;
    /** 悬停预览相对列表面板的方位；左下坞用 right，避免贴边裁切 */
    hoverPreviewSide?: 'left' | 'right';
}

/** 导航列表/悬停：与画布轻壳同闸门，只接受 preview / thumbnails，拒视频原片与 content_ref */
function pickNavigatorThumbDisplaySrc(raw: string): string {
    const trimmed = String(raw || '').trim();
    if (!trimmed || contentStore.isContentRef(trimmed)) return '';
    // 本地 / OSS 一律走轻壳闸门；禁止 accept 失败后回退原 URL（会把 images/ 或超大 dataURL 绑上屏）
    return acceptCanvasLightShellDisplayUrl(trimmed);
}

function NavigatorTypeGlyph({
    node,
    className,
}: {
    node: CanvasNode;
    className?: string;
}) {
    useUiLanguage();
    const cat = getCanvasNodeFilterCategory(node);
    const common = { size: 14, strokeWidth: 1.75 as const, className };
    if (cat === 'video') return <Video {...common} />;
    if (cat === 'audio') return <Music {...common} />;
    if (cat === 'text') return <FileText {...common} />;
    if (cat === 'world') return <Globe {...common} />;
    if (cat === 'director') return <Clapperboard {...common} />;
    return <ImageIcon {...common} />;
}

function NodeThumbEmpty({
    node,
    className,
}: {
    node: CanvasNode;
    className?: string;
}) {
    useUiLanguage();
    return (
        <div
            className={`flex items-center justify-center bg-zinc-800/80 text-zinc-400 ${className || ''}`}
        >
            <NavigatorTypeGlyph node={node} />
        </div>
    );
}

export function NavigatorNodeThumb({
    node,
    className,
    fit = 'cover',
}: {
    node: CanvasNode;
    className?: string;
    fit?: 'cover' | 'contain';
}) {
    useUiLanguage();
    const { src, preferEager, onMediaLoad, onMediaError } = useCanvasNodeThumbSrc(node);
    const displaySrc = pickNavigatorThumbDisplaySrc(src);
    const fitClass = fit === 'contain' ? 'object-contain' : 'object-cover';

    if (!displaySrc) {
        return <NodeThumbEmpty node={node} className={className} />;
    }

    return (
        <img
            src={displaySrc}
            alt=""
            className={`${fitClass} ${className || ''}`}
            draggable={false}
            {...getCanvasImageLoadingProps(preferEager)}
            onLoad={onMediaLoad}
            onError={onMediaError}
        />
    );
}

/** 悬停侧栏：独立挂 hook，有图或文本才渲染外框 */
function NavigatorHoverPreview({
    node,
    textPreview,
    shellClass,
    width,
    height,
    top,
    side,
    offset,
    isDark,
}: {
    node: CanvasNode;
    textPreview: string;
    shellClass: string;
    width: number;
    height: number;
    top: number;
    side: 'left' | 'right';
    offset: number;
    isDark: boolean;
}) {
    useUiLanguage();
    const { src, preferEager, onMediaLoad, onMediaError } = useCanvasNodeThumbSrc(node);
    const displaySrc = pickNavigatorThumbDisplaySrc(src);
    if (!displaySrc && !textPreview) return null;

    const sideStyle = side === 'right' ? { left: offset } : { right: offset };

    if (!displaySrc && textPreview) {
        return (
            <div
                className={`pointer-events-none absolute z-[101] overflow-hidden rounded-[14px] border ${shellClass}`}
                style={{ width: HOVER_TEXT_WIDTH, top, ...sideStyle }}
                data-canvas-navigator-preview="true"
            >
                <div
                    className={`max-h-[300px] overflow-y-auto whitespace-pre-wrap break-all px-2.5 py-2 text-[11px] leading-relaxed ${
                        isDark ? 'text-white/90' : 'text-zinc-800'
                    }`}
                >
                    {textPreview}
                </div>
            </div>
        );
    }

    return (
        <div
            className={`pointer-events-none absolute z-[101] overflow-hidden rounded-[14px] border ${shellClass}`}
            style={{
                width,
                height,
                top,
                ...sideStyle,
            }}
            data-canvas-navigator-preview="true"
        >
            <img
                src={displaySrc}
                alt=""
                className="h-full w-full object-contain"
                draggable={false}
                {...getCanvasImageLoadingProps(preferEager)}
                onLoad={onMediaLoad}
                onError={onMediaError}
            />
        </div>
    );
}

export function CanvasNavigatorNodeGallery({
    nodes,
    groups,
    isDark,
    onClose,
    onNodeFocus,
    onGroupFocus,
    hoverPreviewSide = 'left',
}: CanvasNavigatorNodeGalleryProps) {
    useUiLanguage();
    const [searchQuery, setSearchQuery] = useState('');
    const [filter, setFilter] = useState<NavigatorNodeFilterCategory>('all');
    const [page, setPage] = useState(0);
    const [activeEntryId, setActiveEntryId] = useState<string | null>(null);
    const [hoveredEntryId, setHoveredEntryId] = useState<string | null>(null);
    const [hoverPreviewTop, setHoverPreviewTop] = useState<number | null>(null);
    const [hoverPreviewSize, setHoverPreviewSize] = useState<{ width: number; height: number } | null>(
        null,
    );
    const [panelWidth, setPanelWidth] = useState(GALLERY_PANEL_WIDTH);
    const wrapRef = useRef<HTMLDivElement>(null);
    const panelRef = useRef<HTMLDivElement>(null);
    const listRef = useRef<HTMLDivElement>(null);
    const searchInputRef = useRef<HTMLInputElement>(null);
    const hoveredItemRef = useRef<HTMLButtonElement | null>(null);
    const pageLockRef = useRef(false);

    const galleryEntries = useMemo(
        () => buildNavigatorGalleryEntries(nodes, groups),
        [nodes, groups],
    );

    const filterCounts = useMemo(() => {
        const counts: Record<NavigatorNodeFilterCategory, number> = {
            all: galleryEntries.length,
            image: 0,
            video: 0,
            audio: 0,
            text: 0,
            world: 0,
            director: 0,
        };
        for (const entry of galleryEntries) {
            const members = entry.kind === 'node' ? [entry.node] : entry.memberNodes;
            const seen = new Set<NavigatorNodeFilterCategory>();
            for (const member of members) {
                const cat = getCanvasNodeFilterCategory(member);
                if (seen.has(cat)) continue;
                seen.add(cat);
                counts[cat] += 1;
            }
        }
        return counts;
    }, [galleryEntries]);

    const filteredEntries = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return galleryEntries.filter((entry) => matchNavigatorGalleryEntry(entry, q, filter));
    }, [galleryEntries, filter, searchQuery]);

    const totalPages = Math.max(1, Math.ceil(filteredEntries.length / PAGE_SIZE));
    const safePage = Math.min(page, totalPages - 1);
    const pageEntries = filteredEntries.slice(safePage * PAGE_SIZE, safePage * PAGE_SIZE + PAGE_SIZE);
    const showPagination = filteredEntries.length > PAGE_SIZE;

    const hoveredEntry = hoveredEntryId
        ? filteredEntries.find((entry) => getNavigatorGalleryEntryId(entry) === hoveredEntryId) ?? null
        : null;
    const hoveredPreviewNode =
        hoveredEntry?.kind === 'node'
            ? hoveredEntry.node
            : hoveredEntry?.kind === 'collapsed-group'
              ? hoveredEntry.thumbNode
              : null;
    const hoveredTextPreview = hoveredPreviewNode ? getCanvasNodeTextPreview(hoveredPreviewNode) : '';

    const updateHoverPreviewPosition = useCallback((itemEl: HTMLElement, previewHeight: number) => {
        const wrap = wrapRef.current;
        if (!wrap) return;
        const wrapRect = wrap.getBoundingClientRect();
        const itemRect = itemEl.getBoundingClientRect();
        const top = itemRect.top - wrapRect.top;
        const maxTop = Math.max(0, wrapRect.height - previewHeight);
        setHoverPreviewTop(Math.max(0, Math.min(maxTop, top)));
    }, []);

    const handleItemMouseEnter = useCallback(
        (entry: NavigatorGalleryEntry, e: React.MouseEvent<HTMLButtonElement>) => {
            const previewNode = entry.kind === 'node' ? entry.node : entry.thumbNode;
            const previewSize = getHoverPreviewSize(previewNode);
            hoveredItemRef.current = e.currentTarget;
            setHoveredEntryId(getNavigatorGalleryEntryId(entry));
            setHoverPreviewSize(previewSize);
            updateHoverPreviewPosition(e.currentTarget, previewSize.height);
        },
        [updateHoverPreviewPosition],
    );

    const handleItemMouseLeave = useCallback((entryId: string) => {
        if (hoveredItemRef.current?.dataset.entryId === entryId) {
            hoveredItemRef.current = null;
        }
        setHoveredEntryId((prev) => (prev === entryId ? null : prev));
        setHoverPreviewTop(null);
        setHoverPreviewSize(null);
    }, []);

    useEffect(() => {
        const panel = panelRef.current;
        if (!panel) return;
        const update = () => setPanelWidth(panel.offsetWidth);
        update();
        const ro = new ResizeObserver(update);
        ro.observe(panel);
        return () => ro.disconnect();
    }, []);

    useEffect(() => {
        const list = listRef.current;
        if (!list) return;
        const onScroll = () => {
            if (hoveredItemRef.current && hoverPreviewSize) {
                updateHoverPreviewPosition(hoveredItemRef.current, hoverPreviewSize.height);
            }
        };
        list.addEventListener('scroll', onScroll, { passive: true });
        return () => list.removeEventListener('scroll', onScroll);
    }, [updateHoverPreviewPosition, hoverPreviewSize]);

    useEffect(() => {
        const onResize = () => {
            if (hoveredItemRef.current && hoverPreviewSize) {
                updateHoverPreviewPosition(hoveredItemRef.current, hoverPreviewSize.height);
            }
        };
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, [updateHoverPreviewPosition, hoverPreviewSize]);

    useEffect(() => {
        setPage(0);
    }, [filter, searchQuery]);

    useEffect(() => {
        if (listRef.current) listRef.current.scrollTop = 0;
    }, [safePage]);

    useEffect(() => {
        const id = window.setTimeout(() => searchInputRef.current?.focus(), 0);
        return () => window.clearTimeout(id);
    }, []);

    useEffect(() => {
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key !== 'Escape') return;
            e.preventDefault();
            e.stopPropagation();
            onClose();
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [onClose]);

    useEffect(() => {
        const onPointerDown = (e: PointerEvent) => {
            const target = e.target;
            if (!(target instanceof Element)) return;
            if (wrapRef.current?.contains(target)) return;
            if (target.closest('[data-canvas-navigator-stats]')) return;
            if (target.closest('[data-canvas-navigator-gallery]')) return;
            onClose();
        };
        document.addEventListener('pointerdown', onPointerDown);
        return () => document.removeEventListener('pointerdown', onPointerDown);
    }, [onClose]);

    const goPage = useCallback(
        (target: number) => {
            const next = Math.max(0, Math.min(target, totalPages - 1));
            if (next === safePage || pageLockRef.current) return;
            pageLockRef.current = true;
            setPage(next);
            window.setTimeout(() => {
                pageLockRef.current = false;
            }, PAGE_LOCK_MS);
        },
        [safePage, totalPages],
    );

    const handleEntryClick = useCallback(
        (entry: NavigatorGalleryEntry) => {
            setActiveEntryId(getNavigatorGalleryEntryId(entry));
            if (entry.kind === 'node') {
                onNodeFocus?.(entry.node);
                return;
            }
            onGroupFocus?.(entry.group);
        },
        [onNodeFocus, onGroupFocus],
    );

    const emptyLabel = galleryEntries.length === 0 ? '暂无节点' : '无匹配节点';

    const shellClass = isDark
        ? 'border-[rgba(255,255,255,0.06)] bg-[#1f1f1f] shadow-[0_12px_32px_rgba(0,0,0,0.45),0_1px_3px_rgba(0,0,0,0.3)]'
        : 'border-[rgba(0,0,0,0.18)] bg-white shadow-[0_12px_32px_rgba(0,0,0,0.15)]';
    const itemHoverClass = isDark ? 'hover:bg-white/[0.086]' : 'hover:bg-zinc-100';
    const itemActiveClass = isDark ? 'bg-white/[0.14]' : 'bg-zinc-100';
    const chipActiveClass = isDark ? 'bg-white text-zinc-900' : 'bg-zinc-900 text-white';
    const chipIdleClass = isDark
        ? 'text-white/45 hover:bg-white/10 hover:text-white/90'
        : 'text-zinc-500 hover:bg-zinc-200 hover:text-zinc-800';
    const pageBtnClass = `flex h-[26px] w-[26px] items-center justify-center rounded-[9px] transition-colors disabled:cursor-default disabled:opacity-30 ${
        isDark
            ? 'bg-white/[0.043] text-white/55 hover:bg-white/[0.086] hover:text-white'
            : 'bg-zinc-100 text-zinc-500 hover:bg-zinc-200 hover:text-zinc-800'
    }`;

    return (
        <div
            ref={wrapRef}
            className="relative"
            data-canvas-navigator-gallery-wrap="true"
            onMouseDown={(e) => e.stopPropagation()}
        >
            <div
                ref={panelRef}
                className={`flex w-[min(88vw,248px)] flex-col overflow-hidden rounded-[22px] border ${shellClass}`}
                data-canvas-navigator-gallery="true"
                role="dialog"
                aria-label={tUi("所有节点")}
            >
                <div className="flex shrink-0 items-center justify-between overflow-hidden rounded-t-[22px] px-3 pb-2 pt-3">
                    <h2
                        className={`text-xs font-semibold tracking-[0.2px] ${
                            isDark ? 'text-white/90' : 'text-zinc-800'
                        }`}
                    >
                        {tUi("所有节点")}</h2>
                    <button
                        type="button"
                        className={`flex h-[22px] w-[22px] items-center justify-center rounded-lg transition-colors ${
                            isDark
                                ? 'text-white/38 hover:bg-white/[0.086] hover:text-white'
                                : 'text-zinc-500 hover:bg-zinc-100'
                        }`}
                        onClick={onClose}
                        aria-label={tUi("关闭")}
                    >
                        <X size={12} />
                    </button>
                </div>

                <div
                    ref={listRef}
                    className="rh-scroll-minimal custom-scrollbar max-h-[min(58vh,480px)] min-h-[120px] shrink-0 overflow-y-auto overflow-x-hidden py-1"
                >
                    {pageEntries.length === 0 ? (
                        <div
                            className={`mx-2 my-1 rounded-[10px] px-3 py-4 text-center text-[11px] leading-[1.8] ${
                                isDark ? 'bg-black/15 text-white/38' : 'bg-zinc-100 text-zinc-400'
                            }`}
                        >
                            {tUi(emptyLabel)}
                        </div>
                    ) : (
                        pageEntries.map((entry, idx) => {
                            const entryId = getNavigatorGalleryEntryId(entry);
                            const globalIndex = safePage * PAGE_SIZE + idx + 1;
                            const hovered = hoveredEntryId === entryId;
                            const active = activeEntryId === entryId;
                            const isStack = entry.kind === 'collapsed-group';
                            const thumbNode = isStack ? entry.thumbNode : entry.node;
                            const title = isStack
                                ? getCollapsedGroupDisplayLabel(entry.group)
                                : getCanvasNodeDisplayLabel(entry.node);
                            const subtitle = isStack
                                ? getCollapsedGroupNavigatorSubtitle(entry.group, entry.memberCount)
                                : getCanvasNodeTypeTag(entry.node);
                            return (
                                <button
                                    key={entryId}
                                    type="button"
                                    data-entry-id={entryId}
                                    className={`mx-1.5 flex w-[calc(100%-12px)] items-center gap-1.5 rounded-[10px] px-1.5 py-[7px] text-left transition-colors ${
                                        active ? itemActiveClass : itemHoverClass
                                    } ${hovered && !active ? (isDark ? 'bg-white/[0.086]' : 'bg-zinc-100') : ''}`}
                                    onMouseEnter={(e) => handleItemMouseEnter(entry, e)}
                                    onMouseLeave={() => handleItemMouseLeave(entryId)}
                                    onClick={() => handleEntryClick(entry)}
                                >
                                    <div className="relative h-7 w-7 shrink-0 overflow-visible">
                                        <div className="h-7 w-7 overflow-hidden rounded-lg">
                                            <NavigatorNodeThumb node={thumbNode} className="h-full w-full" />
                                        </div>
                                        {isStack && entry.memberCount > 1 && (
                                            <span
                                                className={`absolute -bottom-0.5 -right-0.5 z-[1] flex h-3 min-w-3 items-center justify-center rounded px-0.5 text-[8px] font-semibold leading-3 ${
                                                    isDark ? 'bg-black/80 text-white' : 'bg-white/95 text-zinc-800'
                                                }`}
                                            >
                                                {entry.memberCount}
                                            </span>
                                        )}
                                        <span
                                            className="absolute -left-0.5 -top-0.5 z-[1] flex h-3 min-w-3 items-center justify-center rounded px-0.5 text-[8px] font-semibold leading-3 text-white bg-black/80"
                                        >
                                            {globalIndex}
                                        </span>
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <div
                                            className={`truncate text-[11px] font-medium ${
                                                isDark ? 'text-white/90' : 'text-zinc-800'
                                            }`}
                                        >
                                            {title}
                                        </div>
                                        <div
                                            className={`truncate text-[9px] ${
                                                isDark ? 'text-white/38' : 'text-zinc-400'
                                            }`}
                                        >
                                            {subtitle}
                                        </div>
                                    </div>
                                    <ChevronRight
                                        size={12}
                                        className={`shrink-0 transition-colors ${
                                            hovered
                                                ? isDark
                                                    ? 'text-white/55'
                                                    : 'text-zinc-500'
                                                : isDark
                                                  ? 'text-white/20'
                                                  : 'text-zinc-300'
                                        }`}
                                    />
                                </button>
                            );
                        })
                    )}
                </div>

                <div className="shrink-0 px-2 pb-2 pt-0.5">
                    {showPagination && (
                        <div className="mb-1 flex items-center justify-center gap-0.5 py-1.5">
                            <button
                                type="button"
                                className={pageBtnClass}
                                disabled={safePage <= 0}
                                onClick={() => goPage(safePage - PAGE_STEP)}
                                title={tUi("向前4页")}
                                aria-label={tUi("向前4页")}
                            >
                                <ChevronsLeft size={12} />
                            </button>
                            <button
                                type="button"
                                className={pageBtnClass}
                                disabled={safePage <= 0}
                                onClick={() => goPage(safePage - 1)}
                                aria-label={tUi("上一页")}
                            >
                                <ChevronLeft size={12} />
                            </button>
                            <span
                                className={`min-w-10 text-center text-[10px] tabular-nums ${
                                    isDark ? 'text-white/55' : 'text-zinc-500'
                                }`}
                            >
                                {`${safePage + 1} / ${totalPages}`}
                            </span>
                            <button
                                type="button"
                                className={pageBtnClass}
                                disabled={safePage >= totalPages - 1}
                                onClick={() => goPage(safePage + 1)}
                                aria-label={tUi("下一页")}
                            >
                                <ChevronRight size={12} />
                            </button>
                            <button
                                type="button"
                                className={pageBtnClass}
                                disabled={safePage >= totalPages - 1}
                                onClick={() => goPage(safePage + PAGE_STEP)}
                                title={tUi("向后4页")}
                                aria-label={tUi("向后4页")}
                            >
                                <ChevronsRight size={12} />
                            </button>
                        </div>
                    )}

                    <div
                        className={`mb-1.5 flex h-8 items-center gap-1 rounded-lg px-2 transition-colors ${
                            isDark
                                ? 'bg-white/[0.14] text-white/50 focus-within:bg-white/[0.18]'
                                : 'bg-zinc-200/80 text-zinc-500 focus-within:bg-zinc-200'
                        }`}
                    >
                        <Search size={12} className="shrink-0" />
                        <input
                            ref={searchInputRef}
                            type="text"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            placeholder={tUi("搜索节点...")}
                            aria-label={tUi("搜索节点")}
                            className={`min-w-0 flex-1 bg-transparent text-[11px] outline-none ${
                                isDark
                                    ? 'text-white/85 placeholder:text-white/25'
                                    : 'text-zinc-800 placeholder:text-zinc-400'
                            }`}
                        />
                        {searchQuery ? (
                            <button
                                type="button"
                                aria-label={tUi("清空搜索")}
                                className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full transition-colors ${
                                    isDark
                                        ? 'bg-white/[0.14] text-white/55 hover:bg-white/[0.22] hover:text-white'
                                        : 'bg-zinc-300 text-zinc-600 hover:bg-zinc-400'
                                }`}
                                onClick={() => setSearchQuery('')}
                            >
                                <X size={10} />
                            </button>
                        ) : null}
                    </div>

                    <div
                        className={`flex flex-wrap gap-0.5 rounded-[10px] p-[3px] ${
                            isDark ? 'bg-white/[0.043]' : 'bg-zinc-100'
                        }`}
                    >
                        {NAVIGATOR_FILTER_CHIPS.map((chip) => {
                            const count = filterCounts[chip.id];
                            if (chip.id !== 'all' && count === 0) return null;
                            const active = filter === chip.id;
                            return (
                                <button
                                    key={chip.id}
                                    type="button"
                                    className={`inline-flex items-center gap-0.5 rounded-lg px-[7px] py-[3px] text-[10px] transition-colors ${
                                        active ? chipActiveClass : chipIdleClass
                                    }`}
                                    onClick={() => setFilter(chip.id)}
                                >
                                    {tUi(chip.label)}
                                    {count > 0 ? (
                                        <span
                                            className={`tabular-nums text-[9px] ${
                                                active
                                                    ? isDark
                                                        ? 'text-zinc-600'
                                                        : 'text-zinc-300'
                                                    : isDark
                                                      ? 'text-white/38'
                                                      : 'text-zinc-400'
                                            }`}
                                        >
                                            {count}
                                        </span>
                                    ) : null}
                                </button>
                            );
                        })}
                    </div>
                </div>
            </div>

            {hoveredPreviewNode && hoverPreviewTop != null && hoverPreviewSize ? (
                <NavigatorHoverPreview
                    node={hoveredPreviewNode}
                    textPreview={hoveredTextPreview}
                    shellClass={shellClass}
                    width={hoverPreviewSize.width}
                    height={hoverPreviewSize.height}
                    top={hoverPreviewTop}
                    side={hoverPreviewSide}
                    offset={panelWidth + HOVER_PREVIEW_GAP}
                    isDark={isDark}
                />
            ) : null}
        </div>
    );
}
