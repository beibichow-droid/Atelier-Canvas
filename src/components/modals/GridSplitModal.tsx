/**
 * 宫格切分弹窗：按切分线分割图片，间隔从线两侧扣除。
 * gridSplitRects / applyImageGridSplit
 */

import React, { useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { X, Grid3X3, Undo2, Eraser, ZoomIn, ZoomOut } from 'lucide-react';
import type { CanvasNode } from '../../types';
import { resolveCropToolModalImageUrl, subscribeMediaBlobInvalidation } from '../../utils/mediaBlobInvalidation';
import type { CropRect } from '../../utils/helpers';
import {
    GRID_SPLIT_PRESETS,
    clampGridGap,
    clampGridLines,
    computeGridSplitRectsCustom,
    computeGridSplitRectsRegular,
    countGridSplitOutput,
    gridSplitRectsToCropRects,
    type GridSplitLine,
} from '../../utils/gridSplitUtils';
import {
    inputImageToolBtnPrimary,
    inputImageToolBtnSecondary,
} from '../../utils/inputImageToolButtonStyles';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const FIT_PADDING = 0.82;

interface GridSplitModalProps {
    isOpen: boolean;
    onClose: () => void;
    imageUrl: string;
    isDark: boolean;
    onConfirm: (regions: CropRect[]) => void;
    nodes?: CanvasNode[];
    sourceNode?: CanvasNode;
}

export const GridSplitModal: React.FC<GridSplitModalProps> = ({
    isOpen,
    onClose,
    imageUrl,
    isDark,
    onConfirm,
    nodes,
    sourceNode,
}) => {
    useUiLanguage();
    const [displayUrl, setDisplayUrl] = useState<string | null>(null);
    const [isResolvingImage, setIsResolvingImage] = useState(false);
    const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
    const [horizontalLines, setHorizontalLines] = useState(1);
    const [verticalLines, setVerticalLines] = useState(2);
    const [gap, setGap] = useState(18);
    const [customMode, setCustomMode] = useState(false);
    const [customLines, setCustomLines] = useState<GridSplitLine[]>([]);
    const [customOrientation, setCustomOrientation] = useState<'h' | 'v'>('h');
    const [customHistory, setCustomHistory] = useState<GridSplitLine[][]>([]);
    const [activePreset, setActivePreset] = useState<string | null>(null);
    const [scale, setScale] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const [isConfirming, setIsConfirming] = useState(false);
    const [dragLineIndex, setDragLineIndex] = useState<number | null>(null);
    const [isPanning, setIsPanning] = useState(false);

    const imageWrapRef = useRef<HTMLDivElement>(null);
    const imageInteractiveRef = useRef<HTMLDivElement>(null);
    const imgRef = useRef<HTMLImageElement>(null);
    const scaleRef = useRef(1);
    const panRef = useRef({ x: 0, y: 0 });
    const panStartRef = useRef<{ clientX: number; clientY: number; panX: number; panY: number } | null>(null);
    const panRafIdRef = useRef<number | null>(null);
    const wheelSyncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const liveSourceNode = useMemo(() => {
        if (!sourceNode) return undefined;
        return nodes?.find((n) => n.id === sourceNode.id) ?? sourceNode;
    }, [nodes, sourceNode]);

    const sourceNodeId = sourceNode?.id || '';
    const liveSourceNodeRef = useRef(liveSourceNode);
    liveSourceNodeRef.current = liveSourceNode;
    const shellRef = useRef<HTMLDivElement>(null);
    const [shellOrigin, setShellOrigin] = useState({ left: 0, top: 0 });
    const [canvasBox, setCanvasBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

    const [displayRect, setDisplayRect] = useState<{
        left: number;
        top: number;
        width: number;
        height: number;
    } | null>(null);
    const [innerDisplaySize, setInnerDisplaySize] = useState<{ width: number; height: number } | null>(
        null,
    );

    const outputCount = countGridSplitOutput(customMode, horizontalLines, verticalLines, customLines);

    const updateDisplayRect = useCallback(() => {
        const wrap = imageWrapRef.current;
        if (!wrap || !imgSize?.w || !imgSize.h) return;
        const wr = wrap.getBoundingClientRect();
        const ar = imgSize.w / imgSize.h;
        const maxW = wr.width * FIT_PADDING;
        const maxH = wr.height * FIT_PADDING;
        let dw: number;
        let dh: number;
        if (maxW / maxH > ar) {
            dh = maxH;
            dw = dh * ar;
        } else {
            dw = maxW;
            dh = dw / ar;
        }
        setInnerDisplaySize({ width: dw, height: dh });
        setDisplayRect({
            left: wr.left + (wr.width - dw) / 2,
            top: wr.top + (wr.height - dh) / 2,
            width: dw,
            height: dh,
        });
        const shellRect = shellRef.current?.getBoundingClientRect();
        setShellOrigin(shellRect ? { left: shellRect.left, top: shellRect.top } : { left: 0, top: 0 });
    }, [imgSize]);

    const applyTransformToInteractive = useCallback(() => {
        const el = imageInteractiveRef.current;
        if (!el) return;
        el.style.transform = `translate(${panRef.current.x}px, ${panRef.current.y}px) scale(${scaleRef.current})`;
    }, []);

    useLayoutEffect(() => {
        applyTransformToInteractive();
    });

    useEffect(() => {
        if (!isOpen) return;
        setDisplayUrl(null);
        setImgSize(null);
        setDisplayRect(null);
        setInnerDisplaySize(null);
        setHorizontalLines(1);
        setVerticalLines(2);
        setGap(18);
        setCustomMode(false);
        setCustomLines([]);
        setCustomHistory([]);
        setCustomOrientation('h');
        setActivePreset(null);
        setScale(1);
        setPan({ x: 0, y: 0 });
        scaleRef.current = 1;
        panRef.current = { x: 0, y: 0 };
        setIsConfirming(false);
        setDragLineIndex(null);
        setIsPanning(false);
        panStartRef.current = null;
        if (panRafIdRef.current != null) {
            cancelAnimationFrame(panRafIdRef.current);
            panRafIdRef.current = null;
        }
    }, [isOpen, imageUrl]);

    useEffect(() => {
        window.dispatchEvent(new CustomEvent('gridSplitModalChange', { detail: isOpen }));
        return () => {
            window.dispatchEvent(new CustomEvent('gridSplitModalChange', { detail: false }));
        };
    }, [isOpen]);

    const [mediaBlobEpoch, setMediaBlobEpoch] = useState(0);

    useEffect(() => subscribeMediaBlobInvalidation(() => setMediaBlobEpoch((e) => e + 1)), []);

    useEffect(() => {
        if (!isOpen || !imageUrl) return;
        let revoked = false;
        const canShowImmediate =
            imageUrl.startsWith('blob:') ||
            imageUrl.startsWith('data:') ||
            /^https?:\/\//i.test(imageUrl);

        setIsResolvingImage(true);
        // 父级从预览升级到原图时必须跟上，避免一直显示缩略图
        if (canShowImmediate) {
            setDisplayUrl(imageUrl);
        } else {
            setDisplayUrl(null);
        }

        (async () => {
            const url = await resolveCropToolModalImageUrl(imageUrl, liveSourceNodeRef.current);
            if (revoked) return;
            if (url) setDisplayUrl(url);
            else if (!canShowImmediate) setDisplayUrl(null);
            setIsResolvingImage(false);
        })().catch(() => {
            if (!revoked) {
                if (!canShowImmediate) setDisplayUrl(null);
                setIsResolvingImage(false);
            }
        });
        return () => {
            revoked = true;
        };
    }, [isOpen, imageUrl, sourceNodeId, mediaBlobEpoch]);

    const handlePreviewImageError = useCallback(() => {
        void (async () => {
            const url = await resolveCropToolModalImageUrl(imageUrl, liveSourceNodeRef.current);
            if (url) setDisplayUrl(url);
        })();
    }, [imageUrl, sourceNodeId]);

    useLayoutEffect(() => {
        if (!isOpen) return;
        const measureBox = () => {
            const host = document.getElementById('canvas-bg');
            if (!host) {
                setCanvasBox(null);
                return;
            }
            const rect = host.getBoundingClientRect();
            setCanvasBox((prev) => {
                if (
                    prev &&
                    prev.left === rect.left &&
                    prev.top === rect.top &&
                    prev.width === rect.width &&
                    prev.height === rect.height
                ) {
                    return prev;
                }
                return { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
            });
        };
        measureBox();
        window.addEventListener('resize', measureBox);
        const host = document.getElementById('canvas-bg');
        const observer = host ? new ResizeObserver(measureBox) : null;
        if (host && observer) observer.observe(host);
        return () => {
            window.removeEventListener('resize', measureBox);
            observer?.disconnect();
        };
    }, [isOpen]);

    useLayoutEffect(() => {
        if (!isOpen) return;
        updateDisplayRect();
    }, [isOpen, canvasBox, imgSize, updateDisplayRect]);

    useEffect(() => {
        if (!imgSize) return;
        const t = requestAnimationFrame(() => updateDisplayRect());
        return () => cancelAnimationFrame(t);
    }, [imgSize, updateDisplayRect]);

    useEffect(() => {
        const el = imageInteractiveRef.current;
        const wrap = imageWrapRef.current;
        if ((!el && !wrap) || !displayRect || !imgSize || !isOpen) return;

        const onWheelNative = (e: WheelEvent) => {
            e.preventDefault();
            e.stopPropagation();
            if (wheelSyncTimeoutRef.current) {
                clearTimeout(wheelSyncTimeoutRef.current);
                wheelSyncTimeoutRef.current = null;
            }
            const MIN_SCALE = 0.25;
            const MAX_SCALE = 5;
            const factor = 1 - e.deltaY * 0.002;
            const s = scaleRef.current;
            const newScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, s * factor));
            if (newScale === s) return;
            const ratio = newScale / s;
            const p = panRef.current;
            panRef.current = {
                x: e.clientX - displayRect.left - (e.clientX - displayRect.left - p.x) * ratio,
                y: e.clientY - displayRect.top - (e.clientY - displayRect.top - p.y) * ratio,
            };
            scaleRef.current = newScale;
            if (el) {
                el.style.transform = `translate(${panRef.current.x}px, ${panRef.current.y}px) scale(${newScale})`;
            }
            wheelSyncTimeoutRef.current = setTimeout(() => {
                wheelSyncTimeoutRef.current = null;
                setScale(scaleRef.current);
                setPan({ ...panRef.current });
            }, 120);
        };

        el?.addEventListener('wheel', onWheelNative, { passive: false });
        wrap?.addEventListener('wheel', onWheelNative, { passive: false });
        return () => {
            el?.removeEventListener('wheel', onWheelNative);
            wrap?.removeEventListener('wheel', onWheelNative);
            if (wheelSyncTimeoutRef.current) {
                clearTimeout(wheelSyncTimeoutRef.current);
                wheelSyncTimeoutRef.current = null;
            }
        };
    }, [displayRect, imgSize, isOpen]);

    useEffect(() => {
        if (!isOpen) return;
        const onWindowMouseMove = (e: MouseEvent) => {
            const startInfo = panStartRef.current;
            if (!startInfo) return;
            panRef.current = {
                x: startInfo.panX + e.clientX - startInfo.clientX,
                y: startInfo.panY + e.clientY - startInfo.clientY,
            };
            if (panRafIdRef.current == null) {
                panRafIdRef.current = requestAnimationFrame(() => {
                    panRafIdRef.current = null;
                    applyTransformToInteractive();
                });
            }
        };
        const onWindowMouseUp = (e: MouseEvent) => {
            if (e.button === 1 || e.button === 2) {
                if (panRafIdRef.current != null) {
                    cancelAnimationFrame(panRafIdRef.current);
                    panRafIdRef.current = null;
                }
                setPan({ ...panRef.current });
                panStartRef.current = null;
                setIsPanning(false);
            }
        };
        const blockContextMenu = (e: MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
        };
        window.addEventListener('mousemove', onWindowMouseMove);
        window.addEventListener('mouseup', onWindowMouseUp);
        window.addEventListener('contextmenu', blockContextMenu, true);
        return () => {
            window.removeEventListener('mousemove', onWindowMouseMove);
            window.removeEventListener('mouseup', onWindowMouseUp);
            window.removeEventListener('contextmenu', blockContextMenu, true);
        };
    }, [isOpen, applyTransformToInteractive]);

    const resetPanZoom = useCallback(() => {
        scaleRef.current = 1;
        panRef.current = { x: 0, y: 0 };
        setScale(1);
        setPan({ x: 0, y: 0 });
        applyTransformToInteractive();
    }, [applyTransformToInteractive]);

    const onImageLoad = () => {
        const img = imgRef.current;
        if (!img?.naturalWidth) return;
        setImgSize({ w: img.naturalWidth, h: img.naturalHeight });
    };

    const applyPreset = (rows: number, cols: number, label: string) => {
        setCustomMode(false);
        setCustomLines([]);
        setCustomHistory([]);
        setHorizontalLines(Math.max(0, rows - 1));
        setVerticalLines(Math.max(0, cols - 1));
        setActivePreset(label);
    };

    const toggleCustomMode = () => {
        setCustomMode((prev) => {
            const next = !prev;
            if (next) {
                setCustomLines([]);
                setCustomHistory([]);
                setActivePreset('自定义');
            } else {
                setActivePreset(null);
            }
            return next;
        });
    };

    const pushHistory = () => {
        setCustomHistory((prev) => [...prev, customLines.map((l) => ({ ...l }))]);
    };

    const undoCustomLine = () => {
        setCustomHistory((prev) => {
            if (!prev.length) return prev;
            const next = [...prev];
            const last = next.pop();
            if (last) setCustomLines(last);
            return next;
        });
        setDragLineIndex(null);
    };

    const clearCustomLines = () => {
        setCustomHistory([]);
        setCustomLines([]);
        setDragLineIndex(null);
    };

    const clientToFraction = useCallback(
        (clientX: number, clientY: number): { fx: number; fy: number } | null => {
            if (!displayRect || !innerDisplaySize || scaleRef.current <= 0) return null;
            const p = panRef.current;
            const s = scaleRef.current;
            const ox = (clientX - displayRect.left - p.x) / s;
            const oy = (clientY - displayRect.top - p.y) / s;
            const cx = displayRect.width / 2;
            const cy = displayRect.height / 2;
            const fx = (ox - cx) / innerDisplaySize.width + 0.5;
            const fy = (oy - cy) / innerDisplaySize.height + 0.5;
            if (fx < 0 || fx > 1 || fy < 0 || fy > 1) return null;
            return { fx, fy };
        },
        [displayRect, innerDisplaySize],
    );

    const findLineHit = (clientX: number, clientY: number): number => {
        if (!displayRect || !innerDisplaySize) return -1;
        const frac = clientToFraction(clientX, clientY);
        if (!frac) return -1;
        const hitWidth = innerDisplaySize.width * scaleRef.current;
        const threshold = 12 / hitWidth;
        let hit = -1;
        let minDist = threshold;
        customLines.forEach((line, index) => {
            const dist =
                line.type === 'h'
                    ? Math.abs(frac.fy - line.pos)
                    : Math.abs(frac.fx - line.pos);
            if (dist < minDist) {
                minDist = dist;
                hit = index;
            }
        });
        return hit;
    };

    const onOverlayMouseDown = (e: React.MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
        if (!imgSize) return;
        if (e.button === 1 || e.button === 2) {
            setIsPanning(true);
            panStartRef.current = {
                clientX: e.clientX,
                clientY: e.clientY,
                panX: panRef.current.x,
                panY: panRef.current.y,
            };
            return;
        }
        if (e.button !== 0 || !customMode) return;
        const hit = findLineHit(e.clientX, e.clientY);
        if (hit >= 0) {
            setDragLineIndex(hit);
            return;
        }
        const frac = clientToFraction(e.clientX, e.clientY);
        if (!frac) return;
        pushHistory();
        const pos = customOrientation === 'h' ? frac.fy : frac.fx;
        const clamped = Math.max(0.02, Math.min(0.98, pos));
        setCustomLines((prev) => {
            const next = [...prev, { type: customOrientation, pos: clamped }];
            setDragLineIndex(next.length - 1);
            return next;
        });
    };

    const onOverlayMouseMove = (e: React.MouseEvent) => {
        if (panStartRef.current) return;
        if (dragLineIndex == null || !customMode) return;
        const frac = clientToFraction(e.clientX, e.clientY);
        if (!frac) return;
        const line = customLines[dragLineIndex];
        if (!line) return;
        const pos = Math.max(0.02, Math.min(0.98, line.type === 'h' ? frac.fy : frac.fx));
        setCustomLines((prev) =>
            prev.map((l, i) => (i === dragLineIndex ? { ...l, pos } : l)),
        );
    };

    const onOverlayMouseUp = (e: React.MouseEvent) => {
        if (e.button === 1 || e.button === 2) {
            if (panRafIdRef.current != null) {
                cancelAnimationFrame(panRafIdRef.current);
                panRafIdRef.current = null;
            }
            setPan({ ...panRef.current });
            panStartRef.current = null;
            setIsPanning(false);
            return;
        }
        setDragLineIndex(null);
    };

    const cursorStyle = isPanning
        ? 'grabbing'
        : customMode
          ? customOrientation === 'h'
              ? 'row-resize'
              : 'col-resize'
          : 'grab';

    const gridGuideLines = useMemo(() => {
        if (!innerDisplaySize) return [];
        const w = innerDisplaySize.width;
        const h = innerDisplaySize.height;
        const lines: { x1: number; y1: number; x2: number; y2: number; key: string }[] = [];
        const halfGapDisplayH = (gap / (imgSize?.h || 1)) * h * 0.5;
        const halfGapDisplayV = (gap / (imgSize?.w || 1)) * w * 0.5;

        if (customMode) {
            customLines.forEach((line, i) => {
                if (line.type === 'h') {
                    const y = line.pos * h;
                    if (gap > 0) {
                        lines.push({ x1: 0, y1: y - halfGapDisplayH, x2: w, y2: y - halfGapDisplayH, key: `ch-${i}-a` });
                        lines.push({ x1: 0, y1: y + halfGapDisplayH, x2: w, y2: y + halfGapDisplayH, key: `ch-${i}-b` });
                    } else {
                        lines.push({ x1: 0, y1: y, x2: w, y2: y, key: `ch-${i}` });
                    }
                } else {
                    const x = line.pos * w;
                    if (gap > 0) {
                        lines.push({ x1: x - halfGapDisplayV, y1: 0, x2: x - halfGapDisplayV, y2: h, key: `cv-${i}-a` });
                        lines.push({ x1: x + halfGapDisplayV, y1: 0, x2: x + halfGapDisplayV, y2: h, key: `cv-${i}-b` });
                    } else {
                        lines.push({ x1: x, y1: 0, x2: x, y2: h, key: `cv-${i}` });
                    }
                }
            });
            return lines;
        }

        const rows = horizontalLines + 1;
        const cols = verticalLines + 1;
        for (let i = 1; i < cols; i++) {
            const x = (i * w) / cols;
            if (gap > 0) {
                lines.push({ x1: x - halfGapDisplayV, y1: 0, x2: x - halfGapDisplayV, y2: h, key: `v-${i}-a` });
                lines.push({ x1: x + halfGapDisplayV, y1: 0, x2: x + halfGapDisplayV, y2: h, key: `v-${i}-b` });
            } else {
                lines.push({ x1: x, y1: 0, x2: x, y2: h, key: `v-${i}` });
            }
        }
        for (let i = 1; i < rows; i++) {
            const y = (i * h) / rows;
            if (gap > 0) {
                lines.push({ x1: 0, y1: y - halfGapDisplayH, x2: w, y2: y - halfGapDisplayH, key: `h-${i}-a` });
                lines.push({ x1: 0, y1: y + halfGapDisplayH, x2: w, y2: y + halfGapDisplayH, key: `h-${i}-b` });
            } else {
                lines.push({ x1: 0, y1: y, x2: w, y2: y, key: `h-${i}` });
            }
        }
        return lines;
    }, [innerDisplaySize, imgSize, gap, customMode, customLines, horizontalLines, verticalLines]);

    const handleConfirm = () => {
        if (!imgSize || outputCount <= 0 || isConfirming) return;
        const rects = customMode
            ? computeGridSplitRectsCustom(imgSize.w, imgSize.h, customLines, gap)
            : computeGridSplitRectsRegular(
                  imgSize.w,
                  imgSize.h,
                  horizontalLines,
                  verticalLines,
                  gap,
              );
        if (!rects.length) return;
        setIsConfirming(true);
        onConfirm(gridSplitRectsToCropRects(rects));
        onClose();
        setIsConfirming(false);
    };

    const adjustScale = (delta: number) => {
        const MIN_SCALE = 0.25;
        const MAX_SCALE = 5;
        const newScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scaleRef.current + delta));
        scaleRef.current = newScale;
        setScale(newScale);
        applyTransformToInteractive();
    };

    if (!isOpen || typeof document === 'undefined') return null;

    const barBg = isDark ? 'bg-[#1a1a1e]/95 border-zinc-700/80' : 'bg-white/95 border-zinc-200';
    const btnSecondary = inputImageToolBtnSecondary(isDark);
    const btnPrimary = inputImageToolBtnPrimary(isDark);
    const textTitle = isDark ? 'text-white' : 'text-zinc-900';
    const textSub = isDark ? 'text-zinc-400' : 'text-zinc-600';
    const textLabel = isDark ? 'text-zinc-500' : 'text-zinc-600';
    const textValue = isDark ? 'text-zinc-200' : 'text-zinc-900';
    const textEmphasis = isDark ? 'text-zinc-300' : 'text-zinc-900';
    const closeBtnClass = isDark
        ? 'border-white/15 bg-black/45 text-white/90 hover:bg-black/65'
        : 'border-zinc-300 bg-white/90 text-zinc-800 hover:bg-zinc-100';
    const fieldClass = isDark
        ? 'border-zinc-600 bg-zinc-900 text-zinc-100'
        : 'border-zinc-300 bg-white text-zinc-800';

    const splitControls = (
        <div className="flex flex-wrap items-center gap-2">
            <button
                type="button"
                onClick={toggleCustomMode}
                className={`rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                    customMode ? btnPrimary : btnSecondary
                }`}
            >
                {tUi("自定义")}
            </button>
            <span className={`text-[11px] ${textLabel}`}>{tUi("预设")}</span>
            {GRID_SPLIT_PRESETS.map((preset) => (
                <button
                    key={preset.label}
                    type="button"
                    onClick={() => applyPreset(preset.rows, preset.cols, preset.label)}
                    className={`rounded-md border px-2 py-1 text-[11px] transition-colors ${
                        activePreset === preset.label && !customMode ? btnPrimary : btnSecondary
                    }`}
                >
                    {tUi(preset.label)}
                </button>
            ))}
            {!customMode && (
                <>
                    <label className={`flex items-center gap-1.5 text-[11px] ${textSub}`}>
                        {tUi("横向线")}
                        <input
                            type="number"
                            min={0}
                            max={20}
                            value={horizontalLines}
                            onChange={(e) => {
                                setHorizontalLines(clampGridLines(Number(e.target.value)));
                                setActivePreset(null);
                            }}
                            className={`w-12 rounded border px-1.5 py-0.5 text-center text-xs ${fieldClass}`}
                        />
                    </label>
                    <label className={`flex items-center gap-1.5 text-[11px] ${textSub}`}>
                        {tUi("竖向线")}
                        <input
                            type="number"
                            min={0}
                            max={20}
                            value={verticalLines}
                            onChange={(e) => {
                                setVerticalLines(clampGridLines(Number(e.target.value)));
                                setActivePreset(null);
                            }}
                            className={`w-12 rounded border px-1.5 py-0.5 text-center text-xs ${fieldClass}`}
                        />
                    </label>
                </>
            )}
            {customMode && (
                <div className="flex items-center gap-1">
                    <button
                        type="button"
                        onClick={() => setCustomOrientation('h')}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs ${
                            customOrientation === 'h' ? btnPrimary : btnSecondary
                        }`}
                    >
                        {tUi("水平")}
                    </button>
                    <button
                        type="button"
                        onClick={() => setCustomOrientation('v')}
                        className={`rounded-lg border px-2.5 py-1.5 text-xs ${
                            customOrientation === 'v' ? btnPrimary : btnSecondary
                        }`}
                    >
                        {tUi("垂直")}
                    </button>
                    <button
                        type="button"
                        onClick={undoCustomLine}
                        disabled={!customHistory.length}
                        className={`rounded-lg border p-1.5 ${btnSecondary} disabled:opacity-40`}
                        title={tUi("撤销")}
                    >
                        <Undo2 size={14} />
                    </button>
                    <button
                        type="button"
                        onClick={clearCustomLines}
                        className={`rounded-lg border p-1.5 ${btnSecondary}`}
                        title={tUi("清除所有线")}
                    >
                        <Eraser size={14} />
                    </button>
                </div>
            )}
            <label className={`ml-auto flex items-center gap-2 text-[11px] ${textSub}`}>
                {tUi("间隔(px)")}
                <input
                    type="range"
                    min={0}
                    max={240}
                    value={gap}
                    onChange={(e) => setGap(clampGridGap(Number(e.target.value)))}
                    className="w-24"
                />
                <span className={`w-8 text-right ${textValue}`}>{gap}</span>
            </label>
            <span className={`text-[11px] font-medium ${textEmphasis}`}>
                {tUi("将输出 ")}{outputCount}{tUi(" 张")}
            </span>
        </div>
    );

    const splitActions = (
        <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
                <span className={`text-[11px] ${textSub}`}>{Math.round(scale * 100)}%</span>
                <button type="button" onClick={() => adjustScale(-0.1)} className={`rounded-lg border p-1.5 ${btnSecondary}`} title={tUi("缩小")}>
                    <ZoomOut size={14} />
                </button>
                <button type="button" onClick={() => adjustScale(0.1)} className={`rounded-lg border p-1.5 ${btnSecondary}`} title={tUi("放大")}>
                    <ZoomIn size={14} />
                </button>
                <button type="button" onClick={resetPanZoom} className={`rounded-lg border px-2 py-1 text-[11px] ${btnSecondary}`}>
                    {tUi("重置")}
                </button>
            </div>
            <div className="flex items-center gap-2">
                <button type="button" onClick={onClose} className={`rounded-xl border px-4 py-2 text-xs ${btnSecondary}`}>
                    {tUi("取消")}
                </button>
                <button
                    type="button"
                    disabled={outputCount <= 0 || isConfirming || !imgSize}
                    onClick={handleConfirm}
                    className={`flex items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-medium transition-colors disabled:opacity-40 ${btnPrimary}`}
                >
                    <Grid3X3 size={14} />
                    {isConfirming ? tUi("裁切中...") : tUi("确定裁切")}
                </button>
            </div>
        </div>
    );

    const panel = (
        <div
            ref={shellRef}
            className="canvas-fullscreen-tool-modal fixed z-[10050] select-none overflow-hidden"
            style={canvasBox
                ? { left: canvasBox.left, top: canvasBox.top, width: canvasBox.width, height: canvasBox.height }
                : { inset: 0 }}
            data-grid-split-modal
            onClick={onClose}
            onMouseDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            onContextMenu={(e) => e.preventDefault()}
        >
            <div className="absolute inset-0 bg-[#0a0a0c]/96 backdrop-blur-[20px]" aria-hidden />

            {/* 右上角关闭 */}
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    onClose();
                }}
                className={`absolute right-5 top-5 z-[10054] flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-md transition-colors ${closeBtnClass}`}
                title={tUi("关闭")}
            >
                <X size={18} strokeWidth={1.75} />
            </button>

            {/* 顶栏 */}
            <div
                className={`absolute left-0 right-0 top-0 z-[10052] border-b px-5 pb-3 pt-5 ${barBg}`}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="pr-12">
                    <h2 className={`text-sm font-semibold ${textTitle}`}>{tUi("宫格切分")}</h2>
                    <p className={`mt-0.5 text-[11px] ${textSub}`}>
                        {tUi("按切分线分割图片，间隔会从线两侧扣除")}</p>
                </div>

                <div className="mt-3">{splitControls}</div>
            </div>

            {/* 图片视口 */}
            <div
                ref={imageWrapRef}
                className="absolute inset-0 z-[10051] flex items-center justify-center px-6 pb-24 pt-36"
                onClick={(e) => e.stopPropagation()}
                onMouseDown={onOverlayMouseDown}
                onContextMenu={(e) => e.preventDefault()}
            >
                {(displayUrl ?? imageUrl) && (
                    <img
                        ref={imgRef}
                        src={displayUrl ?? imageUrl}
                        alt=""
                        className="pointer-events-none absolute h-0 w-0 opacity-0"
                        draggable={false}
                        onLoad={onImageLoad}
                        onError={handlePreviewImageError}
                    />
                )}
                {!displayUrl && isResolvingImage && (
                    <span className={`text-sm ${textSub}`}>{tUi("加载原图中...")}</span>
                )}
            </div>

            {imgSize && displayRect && innerDisplaySize && (
                <div
                    ref={imageInteractiveRef}
                    className="absolute z-[10053] select-none overflow-visible"
                    style={{
                        left: displayRect.left - shellOrigin.left,
                        top: displayRect.top - shellOrigin.top,
                        width: displayRect.width,
                        height: displayRect.height,
                        transformOrigin: '0 0',
                        cursor: cursorStyle,
                    }}
                    onClick={(e) => e.stopPropagation()}
                    onMouseDown={onOverlayMouseDown}
                    onMouseMove={onOverlayMouseMove}
                    onMouseUp={onOverlayMouseUp}
                    onMouseLeave={() => {
                        if (!panStartRef.current) return;
                        if (panRafIdRef.current != null) {
                            cancelAnimationFrame(panRafIdRef.current);
                            panRafIdRef.current = null;
                        }
                        setPan({ ...panRef.current });
                        panStartRef.current = null;
                        setIsPanning(false);
                    }}
                    onContextMenu={(e) => e.preventDefault()}
                >
                    <div
                        className="absolute left-1/2 top-1/2"
                        style={{
                            width: innerDisplaySize.width,
                            height: innerDisplaySize.height,
                            marginLeft: -innerDisplaySize.width / 2,
                            marginTop: -innerDisplaySize.height / 2,
                        }}
                    >
                        {(displayUrl ?? imageUrl) && (
                            <img
                                src={displayUrl ?? imageUrl}
                                alt={tUi("宫格切分源图")}
                                className="block h-full w-full pointer-events-none select-none"
                                draggable={false}
                            />
                        )}
                        <svg
                            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
                            aria-hidden
                        >
                            {gridGuideLines.map((line) => (
                                <g key={line.key}>
                                    <line
                                        x1={line.x1}
                                        y1={line.y1}
                                        x2={line.x2}
                                        y2={line.y2}
                                        stroke="rgba(2,6,23,0.72)"
                                        strokeWidth={3}
                                    />
                                    <line
                                        x1={line.x1}
                                        y1={line.y1}
                                        x2={line.x2}
                                        y2={line.y2}
                                        stroke="rgba(255,255,255,0.92)"
                                        strokeWidth={1.5}
                                    />
                                </g>
                            ))}
                        </svg>
                    </div>
                </div>
            )}

            {/* 底栏 */}
            <div
                className={`absolute bottom-0 left-0 right-0 z-[10052] border-t px-5 py-3 ${barBg}`}
                onClick={(e) => e.stopPropagation()}
            >
                {splitActions}
            </div>
        </div>
    );

    return createPortal(panel, document.body);
};
