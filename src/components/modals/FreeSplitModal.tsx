/**
 * 自由裁切弹窗：全屏高级感裁切 UI，在图片上框选多个区域，确认后按区域顺序拆成多张图
 * 区域使用图片像素坐标，与 helpers.splitImageByRegions 一致
 */

import React, { useState, useRef, useCallback, useEffect, useLayoutEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import {
    X,
    Check,
    Trash2,
    ChevronDown,
    ChevronUp,
    RotateCcw,
    RotateCw,
    FlipHorizontal,
    FlipVertical,
    ZoomIn,
    ZoomOut,
    RefreshCw,
} from 'lucide-react';
import type { CanvasNode } from '../../types';
import type { CropRect } from '../../utils/helpers';
import { resolveCropToolModalImageUrl, subscribeMediaBlobInvalidation } from '../../utils/mediaBlobInvalidation';
import { inputImageToolBtnPrimary } from '../../utils/inputImageToolButtonStyles';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


/** 跨会话持久化：上次选择的裁切比例，再次打开时恢复 */
let lastSplitAspectRatio: number | null = null;

/** 固定裁切比例预设（不含「自由」「原图」） */
const STATIC_ASPECT_PRESETS: { label: string; value: number }[] = [
    { label: '1:1', value: 1 },
    { label: '3:2', value: 3 / 2 },
    { label: '2:3', value: 2 / 3 },
    { label: '4:3', value: 4 / 3 },
    { label: '3:4', value: 3 / 4 },
    { label: '16:9', value: 16 / 9 },
    { label: '9:16', value: 9 / 16 },
    { label: '21:9', value: 21 / 9 },
    { label: '9:21', value: 9 / 21 },
];

function gcd(a: number, b: number): number {
    return b === 0 ? a : gcd(b, a % b);
}

function formatOriginalRatio(w: number, h: number): string {
    const g = gcd(w, h);
    return `${w / g}:${h / g}`;
}

/** 进入裁切时图片占可用区域的比例（留白呼吸感） */
const FIT_PADDING = 0.76;

function inverseRotatePoint(x: number, y: number, steps: number): { x: number; y: number } {
    let lx = x;
    let ly = y;
    for (let i = 0; i < steps; i++) {
        const t = lx;
        lx = -ly;
        ly = t;
    }
    return { x: lx, y: ly };
}

/** 裁切框白色手柄（视觉） */
const CROP_HANDLE_POSITIONS = [
    'left-0 top-0 -translate-x-1/2 -translate-y-1/2',
    'left-1/2 top-0 -translate-x-1/2 -translate-y-1/2',
    'right-0 top-0 translate-x-1/2 -translate-y-1/2',
    'right-0 top-1/2 translate-x-1/2 -translate-y-1/2',
    'right-0 bottom-0 translate-x-1/2 translate-y-1/2',
    'left-1/2 bottom-0 -translate-x-1/2 translate-y-1/2',
    'left-0 bottom-0 -translate-x-1/2 translate-y-1/2',
    'left-0 top-1/2 -translate-x-1/2 -translate-y-1/2',
] as const;

interface FreeSplitModalProps {
    isOpen: boolean;
    onClose: () => void;
    imageUrl: string;
    isDark: boolean;
    onConfirm: (regions: CropRect[]) => void;
    nodes?: CanvasNode[];
    sourceNode?: CanvasNode;
}

export const FreeSplitModal: React.FC<FreeSplitModalProps> = ({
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
    const [regions, setRegions] = useState<CropRect[]>([]);
    const [currentRect, setCurrentRect] = useState<CropRect | null>(null);
    const [drawing, setDrawing] = useState(false);
    const [start, setStart] = useState<{ x: number; y: number } | null>(null);
    const [isConfirming, setIsConfirming] = useState(false);
    const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
    const [resizing, setResizing] = useState<{ index: number; handle: string } | null>(null);
    const [dragging, setDragging] = useState<{ index: number; startX: number; startY: number; origRect: CropRect } | null>(null);
    // 临时编辑状态 - 只在拖拽/调整时使用，避免频繁更新 regions
    const [tempRect, setTempRect] = useState<CropRect | null>(null);
    /** 当前选中的裁切比例，null 表示自由比例（仅影响新绘制的区域）；打开时从 lastSplitAspectRatio 恢复 */
    const [aspectRatio, setAspectRatio] = useState<number | null>(null);
    const [ratioMenuOpen, setRatioMenuOpen] = useState(false);
    const [viewRotation, setViewRotation] = useState(0);
    const [viewFlipH, setViewFlipH] = useState(false);
    const [viewFlipV, setViewFlipV] = useState(false);
    const originalImgSizeRef = useRef<{ w: number; h: number } | null>(null);
    const ratioMenuRef = useRef<HTMLDivElement>(null);
    const toolbarRef = useRef<HTMLDivElement>(null);
    const containerRef = useRef<HTMLDivElement>(null);
    const imageWrapRef = useRef<HTMLDivElement>(null);
    const imgRef = useRef<HTMLImageElement>(null);
    const imageInteractiveRef = useRef<HTMLDivElement>(null);
    const viewRotationRef = useRef(0);
    const viewFlipHRef = useRef(false);
    const viewFlipVRef = useRef(false);
    const [innerDisplaySize, setInnerDisplaySize] = useState<{ width: number; height: number } | null>(null);

    const syncViewRefs = useCallback(() => {
        viewRotationRef.current = viewRotation;
        viewFlipHRef.current = viewFlipH;
        viewFlipVRef.current = viewFlipV;
    }, [viewRotation, viewFlipH, viewFlipV]);

    useEffect(() => {
        syncViewRefs();
    }, [syncViewRefs]);

    const resetPanZoom = useCallback(() => {
        panRef.current = { x: 0, y: 0 };
        scaleRef.current = 1;
        setPan({ x: 0, y: 0 });
        setScale(1);
        const el = imageInteractiveRef.current;
        if (el) el.style.transform = 'translate(0px, 0px) scale(1)';
    }, []);
    const [scale, setScale] = useState(1);
    const [pan, setPan] = useState({ x: 0, y: 0 });
    const scaleRef = useRef(1);
    const panRef = useRef({ x: 0, y: 0 });
    const [isPanning, setIsPanning] = useState(false);
    const panStartRef = useRef<{ clientX: number; clientY: number; panX: number; panY: number } | null>(null);
    const panRafIdRef = useRef<number | null>(null);
    const wheelSyncTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const liveSourceNode = useMemo(() => {
        if (!sourceNode) return undefined;
        return nodes?.find((n) => n.id === sourceNode.id) ?? sourceNode;
    }, [nodes, sourceNode]);

    /** 只依赖节点 id，避免 nodes 数组刷新导致原图解析反复打断、一直卡在「加载中」 */
    const sourceNodeId = sourceNode?.id || '';
    const liveSourceNodeRef = useRef(liveSourceNode);
    liveSourceNodeRef.current = liveSourceNode;

    // 图片显示区域（屏幕坐标），用于 client -> 图片坐标 换算
    const [displayRect, setDisplayRect] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

    const updateDisplayRect = useCallback(() => {
        const wrap = imageWrapRef.current;
        const orig = originalImgSizeRef.current;
        if (!wrap || !orig?.w || !orig.h) return;
        const wr = wrap.getBoundingClientRect();
        const ar = orig.w / orig.h;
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
        const rot = viewRotationRef.current;
        const outerW = rot % 2 === 1 ? dh : dw;
        const outerH = rot % 2 === 1 ? dw : dh;
        setInnerDisplaySize({ width: dw, height: dh });
        setDisplayRect({
            left: wr.left + (wr.width - outerW) / 2,
            top: wr.top + (wr.height - outerH) / 2,
            width: outerW,
            height: outerH,
        });
    }, []);

    useEffect(() => {
        if (!isOpen) return;
        setRegions([]);
        setCurrentRect(null);
        setDrawing(false);
        setStart(null);
        // displayUrl / imgSize 由解析 effect 管理；换原图时不要清空导致回「加载中」
        setDisplayRect(null);
        setInnerDisplaySize(null);
        setScale(1);
        setPan({ x: 0, y: 0 });
        scaleRef.current = 1;
        panRef.current = { x: 0, y: 0 };
        setIsPanning(false);
        setSelectedIndex(null);
        setResizing(null);
        setDragging(null);
        setTempRect(null);
        setAspectRatio(lastSplitAspectRatio);
        setRatioMenuOpen(false);
        setViewRotation(0);
        setViewFlipH(false);
        setViewFlipV(false);
        viewRotationRef.current = 0;
        viewFlipHRef.current = false;
        viewFlipVRef.current = false;
        panStartRef.current = null;
        if (panRafIdRef.current != null) {
            cancelAnimationFrame(panRafIdRef.current);
            panRafIdRef.current = null;
        }
        if (wheelSyncTimeoutRef.current) {
            clearTimeout(wheelSyncTimeoutRef.current);
            wheelSyncTimeoutRef.current = null;
        }
    }, [isOpen]);

    useEffect(() => {
        if (!isOpen) return;
        // 换源图时清空裁切框，但保留当前画面直到新图 onLoad
        setRegions([]);
        setCurrentRect(null);
        setSelectedIndex(null);
        setDrawing(false);
        setStart(null);
        setResizing(null);
        setDragging(null);
        setTempRect(null);
        resetPanZoom();
    }, [isOpen, imageUrl, resetPanZoom]);

    useEffect(() => {
        window.dispatchEvent(new CustomEvent('freeSplitModalChange', { detail: isOpen }));
        return () => {
            window.dispatchEvent(new CustomEvent('freeSplitModalChange', { detail: false }));
        };
    }, [isOpen]);

    const [mediaBlobEpoch, setMediaBlobEpoch] = useState(0);

    useEffect(() => subscribeMediaBlobInvalidation(() => setMediaBlobEpoch((e) => e + 1)), []);

    // 解析原图 URL；可展示的 imageUrl 先上屏，解析到原图后立刻替换（禁止一直停在预览图）
    useEffect(() => {
        if (!isOpen || !imageUrl) return;
        let revoked = false;
        const canShowImmediate =
            imageUrl.startsWith('blob:') ||
            imageUrl.startsWith('data:') ||
            imageUrl.startsWith('asset:') ||
            /^https?:\/\//i.test(imageUrl);

        setIsResolvingImage(true);
        // 父级从预览 URL 升级到原图 URL 时必须跟上，不能 prev || imageUrl 卡在预览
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

    useEffect(() => {
        if (!isOpen) return;
        const onResize = () => updateDisplayRect();
        window.addEventListener('resize', onResize);
        return () => window.removeEventListener('resize', onResize);
    }, [isOpen, updateDisplayRect]);

    useEffect(() => {
        if (imgSize) {
            const t = requestAnimationFrame(() => updateDisplayRect());
            return () => cancelAnimationFrame(t);
        }
    }, [imgSize, viewRotation, updateDisplayRect]);

    const clientToImage = useCallback(
        (clientX: number, clientY: number): { x: number; y: number } | null => {
            if (!displayRect || !innerDisplaySize || !imgSize?.w || !imgSize.h || scaleRef.current <= 0) {
                return null;
            }
            const p = panRef.current;
            const s = scaleRef.current;
            const ox = (clientX - displayRect.left - p.x) / s;
            const oy = (clientY - displayRect.top - p.y) / s;
            const cx = displayRect.width / 2;
            const cy = displayRect.height / 2;
            let lx = ox - cx;
            let ly = oy - cy;
            if (viewFlipHRef.current) lx = -lx;
            if (viewFlipVRef.current) ly = -ly;
            const inv = inverseRotatePoint(lx, ly, viewRotationRef.current);
            lx = inv.x;
            ly = inv.y;
            const nx = lx / innerDisplaySize.width + 0.5;
            const ny = ly / innerDisplaySize.height + 0.5;
            if (nx < 0 || nx > 1 || ny < 0 || ny > 1) return null;
            return { x: nx * imgSize.w, y: ny * imgSize.h };
        },
        [displayRect, innerDisplaySize, imgSize]
    );

    // 检查点击是否在某个区域内
    const findRegionAtPoint = useCallback((imgX: number, imgY: number): number => {
        for (let i = regions.length - 1; i >= 0; i--) {
            const r = regions[i];
            if (imgX >= r.x && imgX <= r.x + r.w && imgY >= r.y && imgY <= r.y + r.h) {
                return i;
            }
        }
        return -1;
    }, [regions]);

    // 检查是否点击在调整手柄上
    const getResizeHandle = useCallback((imgX: number, imgY: number, region: CropRect): string | null => {
        const handleSize = Math.min(region.w, region.h) * 0.15; // 手柄大小为区域尺寸的15%
        const minHandleSize = 8;
        const hs = Math.max(handleSize, minHandleSize);
        
        const inLeft = imgX >= region.x - hs/2 && imgX <= region.x + hs/2;
        const inRight = imgX >= region.x + region.w - hs/2 && imgX <= region.x + region.w + hs/2;
        const inTop = imgY >= region.y - hs/2 && imgY <= region.y + hs/2;
        const inBottom = imgY >= region.y + region.h - hs/2 && imgY <= region.y + region.h + hs/2;
        
        if (inTop && inLeft) return 'nw';
        if (inTop && inRight) return 'ne';
        if (inBottom && inLeft) return 'sw';
        if (inBottom && inRight) return 'se';
        if (inTop) return 'n';
        if (inBottom) return 's';
        if (inLeft) return 'w';
        if (inRight) return 'e';
        return null;
    }, []);

    const onMouseDown = useCallback(
        (e: React.MouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            if (!imgSize || isConfirming) return;
            // 中键或右键：开始拖动图片
            if (e.button === 1 || e.button === 2) {
                setIsPanning(true);
                panStartRef.current = { clientX: e.clientX, clientY: e.clientY, panX: panRef.current.x, panY: panRef.current.y };
                return;
            }
            // 仅左键
            if (e.button !== 0) return;
            const p = clientToImage(e.clientX, e.clientY);
            if (!p) return;

            // 检查是否点击在选中区域的调整手柄上
            if (selectedIndex !== null && regions[selectedIndex]) {
                const handle = getResizeHandle(p.x, p.y, regions[selectedIndex]);
                if (handle) {
                    setResizing({ index: selectedIndex, handle });
                    setStart(p);
                    return;
                }
            }

            // 检查是否点击在某个区域内
            const clickedIndex = findRegionAtPoint(p.x, p.y);
            if (clickedIndex >= 0) {
                setSelectedIndex(clickedIndex);
                // 开始拖动区域
                setDragging({
                    index: clickedIndex,
                    startX: p.x,
                    startY: p.y,
                    origRect: { ...regions[clickedIndex] }
                });
                return;
            }

            // 点击空白区域：取消选中，开始绘制新区域
            setSelectedIndex(null);
            setDrawing(true);
            setStart(p);
            setCurrentRect({ x: p.x, y: p.y, w: 0, h: 0 });
        },
        [imgSize, isConfirming, clientToImage, selectedIndex, regions, findRegionAtPoint, getResizeHandle]
    );

    // 应用 scale/pan 到交互层 DOM（每次渲染后同步 ref，避免父组件重渲染覆盖）
    const applyTransformToInteractive = useCallback(() => {
        const el = imageInteractiveRef.current;
        if (!el) return;
        const s = scaleRef.current;
        const p = panRef.current;
        el.style.transform = `translate(${p.x}px, ${p.y}px) scale(${s})`;
    }, []);

    useLayoutEffect(() => {
        applyTransformToInteractive();
    });

    const onMouseMove = useCallback(
        (e: React.MouseEvent) => {
            const startInfo = panStartRef.current;
            if (startInfo) {
                const newX = startInfo.panX + e.clientX - startInfo.clientX;
                const newY = startInfo.panY + e.clientY - startInfo.clientY;
                panRef.current = { x: newX, y: newY };
                if (panRafIdRef.current == null) {
                    panRafIdRef.current = requestAnimationFrame(() => {
                        panRafIdRef.current = null;
                        applyTransformToInteractive();
                    });
                }
                return;
            }
            
            const p = clientToImage(e.clientX, e.clientY);
            if (!p || !imgSize) return;

            // 调整区域大小 - 只更新临时状态；有比例时按比例锁定
            if (resizing && start) {
                const { index, handle } = resizing;
                const region = tempRect || regions[index];
                if (!region) return;
                const orig = regions[index];
                const origRight = orig.x + orig.w;
                const origBottom = orig.y + orig.h;
                const r = aspectRatio;

                let newX = region.x, newY = region.y, newW = region.w, newH = region.h;

                if (r != null) {
                    // 按比例锁定：根据手柄固定锚点，另一轴由比例推导
                    if (handle === 'e') {
                        newW = Math.max(10, Math.min(p.x - orig.x, imgSize.w - orig.x));
                        newH = newW / r;
                        newX = orig.x; newY = orig.y;
                    } else if (handle === 'w') {
                        newX = Math.max(0, Math.min(p.x, origRight - 10));
                        newW = origRight - newX;
                        newH = newW / r;
                        newY = origBottom - newH;
                    } else if (handle === 's') {
                        newH = Math.max(10, Math.min(p.y - orig.y, imgSize.h - orig.y));
                        newW = newH * r;
                        newX = orig.x; newY = orig.y;
                    } else if (handle === 'n') {
                        newY = Math.max(0, Math.min(p.y, origBottom - 10));
                        newH = origBottom - newY;
                        newW = newH * r;
                        newX = origRight - newW;
                    } else if (handle === 'se') {
                        newW = Math.max(10, Math.min(p.x - orig.x, imgSize.w - orig.x));
                        newH = newW / r;
                        newX = orig.x; newY = orig.y;
                        if (orig.y + newH > imgSize.h) {
                            newH = Math.max(10, imgSize.h - orig.y);
                            newW = newH * r;
                        }
                    } else if (handle === 'nw') {
                        newX = Math.max(0, Math.min(p.x, origRight - 10));
                        newY = Math.max(0, Math.min(p.y, origBottom - 10));
                        newW = origRight - newX;
                        newH = newW / r;
                        newY = origBottom - newH;
                        if (newY < 0) {
                            newY = 0;
                            newH = origBottom;
                            newW = newH * r;
                            newX = origRight - newW;
                        }
                    } else if (handle === 'ne') {
                        newW = Math.max(10, Math.min(p.x - orig.x, imgSize.w - orig.x));
                        newH = newW / r;
                        newX = orig.x;
                        newY = origBottom - newH;
                        if (newY < 0) {
                            newY = 0;
                            newH = origBottom;
                            newW = newH * r;
                        }
                    } else if (handle === 'sw') {
                        newX = Math.max(0, Math.min(p.x, origRight - 10));
                        newH = Math.max(10, Math.min(p.y - orig.y, imgSize.h - orig.y));
                        newW = newH * r;
                        newX = origRight - newW;
                        newY = orig.y;
                        if (newX < 0) {
                            newX = 0;
                            newW = origRight;
                            newH = newW / r;
                        }
                    }
                } else {
                    // 自由比例
                    if (handle.includes('w')) {
                        newX = Math.max(0, Math.min(p.x, origRight - 10));
                        newW = origRight - newX;
                    }
                    if (handle.includes('e')) {
                        newW = Math.max(10, Math.min(p.x - orig.x, imgSize.w - orig.x));
                        newX = orig.x;
                    }
                    if (handle.includes('n')) {
                        newY = Math.max(0, Math.min(p.y, origBottom - 10));
                        newH = origBottom - newY;
                    }
                    if (handle.includes('s')) {
                        newH = Math.max(10, Math.min(p.y - orig.y, imgSize.h - orig.y));
                        newY = orig.y;
                    }
                }

                newW = Math.max(10, Math.min(newW, imgSize.w));
                newH = Math.max(10, Math.min(newH, imgSize.h));
                newX = Math.max(0, Math.min(newX, imgSize.w - newW));
                newY = Math.max(0, Math.min(newY, imgSize.h - newH));

                setTempRect({ x: Math.round(newX), y: Math.round(newY), w: Math.round(newW), h: Math.round(newH) });
                return;
            }

            // 拖动区域 - 只更新临时状态
            if (dragging) {
                const { startX, startY, origRect } = dragging;
                const dx = p.x - startX;
                const dy = p.y - startY;
                
                const newX = Math.max(0, Math.min(origRect.x + dx, imgSize.w - origRect.w));
                const newY = Math.max(0, Math.min(origRect.y + dy, imgSize.h - origRect.h));

                setTempRect({ ...origRect, x: Math.round(newX), y: Math.round(newY) });
                return;
            }

            // 绘制新区域
            if (!drawing || !start) return;
            const r = aspectRatio;
            let x: number, y: number, w: number, h: number;
            if (r == null) {
                x = Math.min(start.x, p.x);
                y = Math.min(start.y, p.y);
                w = Math.abs(p.x - start.x);
                h = Math.abs(p.y - start.y);
            } else {
                const dx = Math.abs(p.x - start.x);
                const dy = Math.abs(p.y - start.y);
                const x0 = Math.min(start.x, p.x);
                const y0 = Math.min(start.y, p.y);
                if (r >= 1) {
                    w = Math.min(dx, dy * r);
                    h = w / r;
                } else {
                    h = Math.min(dy, dx / r);
                    w = h * r;
                }
                x = x0;
                y = y0;
            }
            if (imgSize.w > 0 && imgSize.h > 0) {
                w = Math.min(w, imgSize.w - x);
                h = Math.min(h, imgSize.h - y);
                x = Math.max(0, x);
                y = Math.max(0, y);
                w = Math.max(0, w);
                h = Math.max(0, h);
            }
            setCurrentRect({ x, y, w, h });
        },
        [drawing, start, imgSize, clientToImage, resizing, regions, dragging, tempRect, applyTransformToInteractive, aspectRatio]
    );

    const onMouseUp = useCallback(
        (e?: React.MouseEvent) => {
            if (e?.button === 1 || e?.button === 2) {
                if (panRafIdRef.current != null) {
                    cancelAnimationFrame(panRafIdRef.current);
                    panRafIdRef.current = null;
                }
                setPan(panRef.current);
                panStartRef.current = null;
                setIsPanning(false);
                return;
            }

            // 结束调整大小 - 将临时状态应用到 regions
            if (resizing && tempRect) {
                const { index } = resizing;
                setRegions(prev => prev.map((r, i) => i === index ? tempRect : r));
                setResizing(null);
                setStart(null);
                setTempRect(null);
                return;
            }

            // 结束拖动 - 将临时状态应用到 regions
            if (dragging && tempRect) {
                const { index } = dragging;
                setRegions(prev => prev.map((r, i) => i === index ? tempRect : r));
                setDragging(null);
                setTempRect(null);
                return;
            }

            // 清理未完成的拖拽/调整状态
            if (resizing) { setResizing(null); setStart(null); setTempRect(null); return; }
            if (dragging) { setDragging(null); setTempRect(null); return; }

            // 结束绘制新区域
            if (!drawing || !currentRect) return;
            if (currentRect.w >= 4 && currentRect.h >= 4) {
                const newIndex = regions.length;
                setRegions((prev) => [
                    ...prev,
                    {
                        x: Math.round(currentRect.x),
                        y: Math.round(currentRect.y),
                        w: Math.round(Math.min(currentRect.w, imgSize!.w - currentRect.x)),
                        h: Math.round(Math.min(currentRect.h, imgSize!.h - currentRect.y)),
                    },
                ]);
                setSelectedIndex(newIndex); // 自动选中新创建的区域
            }
            setDrawing(false);
            setStart(null);
            setCurrentRect(null);
        },
        [drawing, currentRect, imgSize, resizing, dragging, regions.length, tempRect]
    );

    const removeRegion = useCallback((index: number) => {
        setRegions((prev) => prev.filter((_, i) => i !== index));
        setSelectedIndex((prev) => {
            if (prev === null) return null;
            if (prev === index) return null;
            if (prev > index) return prev - 1;
            return prev;
        });
    }, []);

    const handleConfirm = useCallback(() => {
        if (regions.length === 0 || !imgSize) return;
        setIsConfirming(true);
        onConfirm(regions);
        onClose();
        setIsConfirming(false);
    }, [regions, imgSize, onConfirm, onClose]);

    const handleClose = useCallback(() => {
        if (!isConfirming) onClose();
    }, [onClose, isConfirming]);

    useEffect(() => {
        if (!isOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                handleClose();
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isOpen, handleClose]);

    const onMouseMoveRef = useRef(onMouseMove);
    const onMouseUpRef = useRef(onMouseUp);
    onMouseMoveRef.current = onMouseMove;
    onMouseUpRef.current = onMouseUp;

    // 弹窗打开时在 window 监听移动/抬起，避免拖出图片交互层后事件穿透到画布
    useEffect(() => {
        if (!isOpen) return;
        const onWindowMouseMove = (e: MouseEvent) => {
            onMouseMoveRef.current(e as unknown as React.MouseEvent);
        };
        const onWindowMouseUp = (e: MouseEvent) => {
            onMouseUpRef.current(e as unknown as React.MouseEvent);
            if (e.button === 1 || e.button === 2) {
                if (panRafIdRef.current != null) {
                    cancelAnimationFrame(panRafIdRef.current);
                    panRafIdRef.current = null;
                }
                setPan(panRef.current);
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
    }, [isOpen]);

    // 滚轮缩放：用 ref 更新 + 直接写 DOM，避免 setState 导致每帧重渲染；结束后再同步 state
    useEffect(() => {
        const el = imageInteractiveRef.current;
        const wrap = imageWrapRef.current;
        if ((!el && !wrap) || !displayRect || !imgSize) return;
        const onWheelNative = (e: WheelEvent) => {
            e.preventDefault();
            e.stopPropagation();
            if (wheelSyncTimeoutRef.current) {
                clearTimeout(wheelSyncTimeoutRef.current);
                wheelSyncTimeoutRef.current = null;
            }
            const MIN_SCALE = 0.5;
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
                setPan(panRef.current);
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
    }, [displayRect, imgSize]);

    // 图片加载后更新显示区域；预览→原图尺寸变化时清空裁切框，避免坐标错位
    const onImageLoad = useCallback(() => {
        const img = imgRef.current;
        if (img) {
            const size = { w: img.naturalWidth, h: img.naturalHeight };
            const prev = originalImgSizeRef.current;
            if (prev && (prev.w !== size.w || prev.h !== size.h)) {
                setRegions([]);
                setCurrentRect(null);
                setSelectedIndex(null);
                setDrawing(false);
                setStart(null);
                setResizing(null);
                setDragging(null);
                setTempRect(null);
                resetPanZoom();
            }
            originalImgSizeRef.current = size;
            setImgSize(size);
            setTimeout(updateDisplayRect, 0);
        }
    }, [updateDisplayRect, resetPanZoom]);

    const aspectPresets = useMemo(() => {
        const base: { label: string; value: number | null }[] = [{ label: '自由', value: null }];
        const orig = originalImgSizeRef.current;
        if (orig) {
            base.push({
                label: `原图 (${formatOriginalRatio(orig.w, orig.h)})`,
                value: orig.w / orig.h,
            });
        }
        return [...base, ...STATIC_ASPECT_PRESETS];
    }, [imgSize]);

    const aspectLabel = useMemo(() => {
        const hit = aspectPresets.find((p) => p.value === aspectRatio);
        if (hit) return hit.label;
        if (aspectRatio == null) return '自由';
        return aspectRatio >= 1
            ? `${Math.round(aspectRatio * 100) / 100}:1`
            : `1:${Math.round((1 / aspectRatio) * 100) / 100}`;
    }, [aspectPresets, aspectRatio]);

    useEffect(() => {
        if (!ratioMenuOpen) return;
        const onDocClick = (e: MouseEvent) => {
            if (!ratioMenuRef.current?.contains(e.target as Node)) {
                setRatioMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', onDocClick);
        return () => document.removeEventListener('mousedown', onDocClick);
    }, [ratioMenuOpen]);

    const applyViewChange = useCallback(
        (next: { rotation?: number; flipH?: boolean; flipV?: boolean }) => {
            if (next.rotation != null) {
                viewRotationRef.current = next.rotation;
                setViewRotation(next.rotation);
            }
            if (next.flipH != null) {
                viewFlipHRef.current = next.flipH;
                setViewFlipH(next.flipH);
            }
            if (next.flipV != null) {
                viewFlipVRef.current = next.flipV;
                setViewFlipV(next.flipV);
            }
            resetPanZoom();
            requestAnimationFrame(() => updateDisplayRect());
        },
        [resetPanZoom, updateDisplayRect]
    );

    const handleRotateCW = useCallback(() => {
        if (!imgSize) return;
        applyViewChange({ rotation: (viewRotationRef.current + 1) % 4 });
    }, [imgSize, applyViewChange]);

    const handleRotateCCW = useCallback(() => {
        if (!imgSize) return;
        applyViewChange({ rotation: (viewRotationRef.current + 3) % 4 });
    }, [imgSize, applyViewChange]);

    const handleFlipH = useCallback(() => {
        if (!imgSize) return;
        applyViewChange({ flipH: !viewFlipHRef.current });
    }, [imgSize, applyViewChange]);

    const handleFlipV = useCallback(() => {
        if (!imgSize) return;
        applyViewChange({ flipV: !viewFlipVRef.current });
    }, [imgSize, applyViewChange]);

    const handleResetView = useCallback(() => {
        const orig = originalImgSizeRef.current;
        viewRotationRef.current = 0;
        viewFlipHRef.current = false;
        viewFlipVRef.current = false;
        setViewRotation(0);
        setViewFlipH(false);
        setViewFlipV(false);
        if (orig) setImgSize({ ...orig });
        resetPanZoom();
        setRegions([]);
        setCurrentRect(null);
        setSelectedIndex(null);
        setDrawing(false);
        setStart(null);
        setResizing(null);
        setDragging(null);
        setTempRect(null);
        requestAnimationFrame(() => updateDisplayRect());
    }, [resetPanZoom, updateDisplayRect]);

    const zoomByFactor = useCallback(
        (factor: number) => {
            if (!displayRect || !imgSize) return;
            const MIN_SCALE = 0.5;
            const MAX_SCALE = 5;
            const s = scaleRef.current;
            const newScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, s * factor));
            if (newScale === s) return;
            const ratio = newScale / s;
            const cx = displayRect.left + displayRect.width / 2;
            const cy = displayRect.top + displayRect.height / 2;
            const p = panRef.current;
            panRef.current = {
                x: cx - displayRect.left - (cx - displayRect.left - p.x) * ratio,
                y: cy - displayRect.top - (cy - displayRect.top - p.y) * ratio,
            };
            scaleRef.current = newScale;
            const el = imageInteractiveRef.current;
            if (el) {
                el.style.transform = `translate(${panRef.current.x}px, ${panRef.current.y}px) scale(${newScale})`;
            }
            setScale(newScale);
            setPan(panRef.current);
        },
        [displayRect, imgSize]
    );

    const imageViewTransform = useMemo(() => {
        const parts: string[] = [];
        if (viewRotation) parts.push(`rotate(${viewRotation * 90}deg)`);
        if (viewFlipH) parts.push('scaleX(-1)');
        if (viewFlipV) parts.push('scaleY(-1)');
        return parts.length ? parts.join(' ') : undefined;
    }, [viewRotation, viewFlipH, viewFlipV]);


    // 获取光标样式
    const getCursorStyle = useCallback(() => {
        if (isPanning) return 'grabbing';
        if (resizing) {
            const h = resizing.handle;
            if (h === 'nw' || h === 'se') return 'nwse-resize';
            if (h === 'ne' || h === 'sw') return 'nesw-resize';
            if (h === 'n' || h === 's') return 'ns-resize';
            if (h === 'e' || h === 'w') return 'ew-resize';
        }
        if (dragging) return 'move';
        return 'crosshair';
    }, [isPanning, resizing, dragging]);

    if (!isOpen) return null;

    const toolbarShell = isDark
        ? 'border-zinc-700/80 bg-[#1a1a1e] shadow-2xl'
        : 'border-zinc-200 bg-white shadow-md';
    const toolbarBtn = isDark
        ? 'flex h-8 w-8 items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-white/10 hover:text-white'
        : 'flex h-8 w-8 items-center justify-center rounded-lg text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900';
    const toolbarDivider = isDark ? 'mx-1 h-5 w-px bg-zinc-700/80' : 'mx-1 h-5 w-px bg-zinc-200';
    const ratioBtnClass = isDark
        ? ratioMenuOpen
            ? 'border-zinc-600 bg-[#232326] text-zinc-100'
            : 'border-zinc-700/80 bg-zinc-900/60 text-zinc-200 hover:bg-zinc-800/80'
        : ratioMenuOpen
          ? 'border-zinc-300 bg-zinc-100 text-zinc-900'
          : 'border-zinc-200 bg-zinc-50 text-zinc-800 hover:bg-zinc-100';
    const ratioMenuShell = isDark
        ? 'border-zinc-600/90 bg-[#232326] shadow-[0_12px_40px_rgba(0,0,0,0.55)]'
        : 'border-zinc-200 bg-white shadow-md';
    const ratioMenuHeader = isDark
        ? 'border-b border-zinc-700/80 text-zinc-400'
        : 'border-b border-zinc-100 text-zinc-500';
    const ratioMenuItem = (selected: boolean) =>
        selected
            ? isDark
                ? 'bg-white text-zinc-900'
                : 'bg-zinc-900 text-white'
            : isDark
              ? 'text-zinc-200 hover:bg-zinc-700/60'
              : 'text-zinc-700 hover:bg-zinc-100';
    const closeBtnClass = isDark
        ? 'border-white/15 bg-black/45 text-white/90 hover:bg-black/65'
        : 'border-zinc-300 bg-white/90 text-zinc-800 hover:bg-zinc-100';
    const labelMuted = 'text-zinc-500';
    const labelValue = isDark ? 'text-white' : 'text-zinc-900';

    const focusRect = (() => {
        if (drawing && currentRect && currentRect.w >= 2 && currentRect.h >= 2) return currentRect;
        if (selectedIndex !== null && regions[selectedIndex]) {
            const isEditing = resizing?.index === selectedIndex || dragging?.index === selectedIndex;
            return isEditing && tempRect ? tempRect : regions[selectedIndex];
        }
        return null;
    })();

    const showCropMask = Boolean(focusRect && focusRect.w >= 4 && focusRect.h >= 4);

    const renderCropBox = (rect: CropRect, key: string | number, opts: {
        isSelected: boolean;
        showHandles: boolean;
        showMask: boolean;
        index?: number;
    }) => (
        <div
            key={key}
            className="absolute"
            style={{
                left: `${(rect.x / imgSize!.w) * 100}%`,
                top: `${(rect.y / imgSize!.h) * 100}%`,
                width: `${(rect.w / imgSize!.w) * 100}%`,
                height: `${(rect.h / imgSize!.h) * 100}%`,
                border: opts.isSelected ? '1px solid rgba(255,255,255,0.95)' : '1px solid rgba(255,255,255,0.45)',
                boxShadow: opts.showMask ? '0 0 0 100vmax rgba(0,0,0,0.62)' : undefined,
            }}
        >
            {opts.index != null && (
                <>
                    <span className="absolute left-1 top-1 rounded bg-black/50 px-1 py-0.5 text-[10px] font-medium leading-none text-white/90">
                        {opts.index + 1}
                    </span>
                    <button
                        type="button"
                        onClick={(e) => {
                            e.stopPropagation();
                            removeRegion(opts.index!);
                        }}
                        className="pointer-events-auto absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded bg-black/50 text-white/80 hover:bg-red-500/80 hover:text-white"
                        title={tUi("删除")}
                    >
                        <Trash2 size={10} />
                    </button>
                </>
            )}
            {opts.showHandles && (
                <>
                    {CROP_HANDLE_POSITIONS.map((pos, idx) => (
                        <div
                            key={idx}
                            className={`absolute ${pos} h-2 w-2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.35)]`}
                        />
                    ))}
                </>
            )}
        </div>
    );

    const panel = (
        <div
            ref={containerRef}
            className="canvas-fullscreen-tool-modal fixed inset-0 z-[10050] select-none"
            data-free-split-modal
            onClick={handleClose}
            onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
            }}
            onContextMenu={(e) => e.preventDefault()}
        >
            {/* 背景模糊 + 底色 */}
            <div
                className="absolute inset-0 bg-[#0a0a0c]/92 backdrop-blur-[20px] saturate-110"
                aria-hidden
            />

            {/* 关闭 */}
            <button
                type="button"
                onClick={(e) => {
                    e.stopPropagation();
                    handleClose();
                }}
                className={`fixed right-5 top-5 z-[10054] flex h-9 w-9 items-center justify-center rounded-full border backdrop-blur-md transition-colors ${closeBtnClass}`}
                title={tUi("关闭")}
            >
                <X size={18} strokeWidth={1.75} />
            </button>

            {/* 全屏图片区（仅用于测量布局） */}
            <div
                ref={imageWrapRef}
                className="fixed inset-0 z-[10051] flex items-center justify-center px-6 pb-28 pt-14"
                onClick={(e) => e.stopPropagation()}
                onMouseDown={onMouseDown}
                onContextMenu={(e) => e.preventDefault()}
            >
                {(displayUrl ?? (!imageUrl.startsWith('content_ref:') && !isResolvingImage ? imageUrl : null)) && (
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
                    <span className={`text-sm ${isDark ? 'text-zinc-400' : 'text-zinc-500'}`}>{tUi("加载中...")}</span>
                )}
            </div>

            {/* 交互裁切层 */}
            {imgSize && displayRect && innerDisplaySize && (
                <div
                    ref={imageInteractiveRef}
                    className="fixed z-[10053] select-none overflow-visible"
                    style={{
                        left: displayRect.left,
                        top: displayRect.top,
                        width: displayRect.width,
                        height: displayRect.height,
                        transformOrigin: '0 0',
                        cursor: getCursorStyle(),
                    }}
                    onMouseDown={onMouseDown}
                    onMouseLeave={() => {
                        if (!panStartRef.current) return;
                        if (panRafIdRef.current != null) {
                            cancelAnimationFrame(panRafIdRef.current);
                            panRafIdRef.current = null;
                        }
                        setPan(panRef.current);
                        panStartRef.current = null;
                        setIsPanning(false);
                    }}
                    onContextMenu={(e) => e.preventDefault()}
                    onClick={(e) => e.stopPropagation()}
                    aria-hidden
                >
                    <div
                        className="absolute left-1/2 top-1/2"
                        style={{
                            width: innerDisplaySize.width,
                            height: innerDisplaySize.height,
                            marginLeft: -innerDisplaySize.width / 2,
                            marginTop: -innerDisplaySize.height / 2,
                            transform: imageViewTransform,
                            transformOrigin: 'center center',
                        }}
                    >
                        {(displayUrl ?? imageUrl) && (
                            <img
                                src={displayUrl ?? imageUrl}
                                alt={tUi("裁切源")}
                                className="block h-full w-full object-contain pointer-events-none select-none"
                                draggable={false}
                                onError={handlePreviewImageError}
                            />
                        )}
                        <div className="absolute inset-0 pointer-events-none">
                            {regions.map((r, i) => {
                                const isSelected = selectedIndex === i;
                                const isEditing = isSelected && (resizing?.index === i || dragging?.index === i);
                                const rect = isEditing && tempRect ? tempRect : r;
                                const isFocus = Boolean(
                                    focusRect &&
                                        (focusRect === rect ||
                                            (rect.x === focusRect.x &&
                                                rect.y === focusRect.y &&
                                                rect.w === focusRect.w &&
                                                rect.h === focusRect.h)),
                                );
                                return renderCropBox(rect, i, {
                                    isSelected,
                                    showHandles: isSelected && !isEditing,
                                    showMask: isFocus && showCropMask,
                                    index: i,
                                });
                            })}
                            {currentRect &&
                                currentRect.w >= 2 &&
                                currentRect.h >= 2 &&
                                renderCropBox(currentRect, 'drawing', {
                                    isSelected: true,
                                    showHandles: false,
                                    showMask: showCropMask,
                                })}
                        </div>
                    </div>
                </div>
            )}

            {/* 底部工具栏 */}
            <div
                ref={toolbarRef}
                className={`fixed bottom-6 left-1/2 z-[10054] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-2 overflow-visible rounded-2xl border px-3 py-2 ${toolbarShell}`}
                onClick={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
            >
                {/* 裁剪比例 */}
                <div ref={ratioMenuRef} className="relative z-[110]">
                    <button
                        type="button"
                        onClick={() => setRatioMenuOpen((o) => !o)}
                        className={`flex h-9 items-center gap-2 rounded-xl border px-3 text-xs transition-colors ${ratioBtnClass}`}
                    >
                        <span className={labelMuted}>{tUi("裁剪比例")}</span>
                        <span className={`font-medium ${labelValue}`}>{tUi(aspectLabel)}</span>
                        {ratioMenuOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                    </button>
                    {ratioMenuOpen && (
                        <div className={`absolute bottom-full left-0 z-[110] mb-2 w-52 overflow-hidden rounded-xl border py-1 ${ratioMenuShell}`}>
                            <div className={`px-3 py-2 text-[11px] font-medium ${ratioMenuHeader}`}>
                                {tUi("裁剪比例")}</div>
                            {aspectPresets.map((preset) => {
                                const selected = aspectRatio === preset.value;
                                return (
                                    <button
                                        key={tUi(preset.label)}
                                        type="button"
                                        onClick={() => {
                                            lastSplitAspectRatio = preset.value;
                                            setAspectRatio(preset.value);
                                            setRatioMenuOpen(false);
                                        }}
                                        className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs transition-colors ${ratioMenuItem(selected)}`}
                                    >
                                        <span>{tUi(preset.label)}</span>
                                        {selected && <Check size={14} />}
                                    </button>
                                );
                            })}
                        </div>
                    )}
                </div>

                <div className={toolbarDivider} />

                {/* 调整 */}
                <div className="flex items-center gap-0.5">
                    <span className={`mr-1 text-[11px] ${labelMuted}`}>{tUi("调整")}</span>
                    <button type="button" className={toolbarBtn} onClick={() => zoomByFactor(0.85)} title={tUi("缩小")}>
                        <ZoomOut size={16} strokeWidth={1.5} />
                    </button>
                    <button type="button" className={toolbarBtn} onClick={() => zoomByFactor(1.15)} title={tUi("放大")}>
                        <ZoomIn size={16} strokeWidth={1.5} />
                    </button>
                    <button type="button" className={toolbarBtn} onClick={handleRotateCCW} title={tUi("逆时针旋转")}>
                        <RotateCcw size={16} strokeWidth={1.5} />
                    </button>
                    <button type="button" className={toolbarBtn} onClick={handleFlipV} title={tUi("垂直翻转")}>
                        <FlipVertical size={16} strokeWidth={1.5} />
                    </button>
                    <button type="button" className={toolbarBtn} onClick={handleRotateCW} title={tUi("顺时针旋转")}>
                        <RotateCw size={16} strokeWidth={1.5} />
                    </button>
                    <button type="button" className={toolbarBtn} onClick={handleFlipH} title={tUi("水平翻转")}>
                        <FlipHorizontal size={16} strokeWidth={1.5} />
                    </button>
                    <button type="button" className={toolbarBtn} onClick={handleResetView} title={tUi("重置")}>
                        <RefreshCw size={15} strokeWidth={1.5} />
                    </button>
                </div>

                <div className={toolbarDivider} />

                {/* 确认 */}
                <button
                    type="button"
                    onClick={handleConfirm}
                    disabled={regions.length === 0 || isConfirming}
                    className={`flex h-9 shrink-0 items-center gap-1.5 rounded-xl border px-4 text-xs font-medium transition-colors disabled:pointer-events-none disabled:opacity-40 ${inputImageToolBtnPrimary(isDark)}`}
                >
                    <Check size={14} />
                    {isConfirming ? tUi("处理中…") : regions.length > 0 ? tUi("确认修改 ({0})", regions.length) : tUi("确认修改")}
                </button>
            </div>
        </div>
    );

    return createPortal(panel, document.body);
};
