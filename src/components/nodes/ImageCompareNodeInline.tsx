import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, Eye, SplitSquareHorizontal, X } from 'lucide-react';
import type { CanvasNode, CanvasData, Connection } from '../../types';
import { drawCanvasToImage } from '../../utils/canvasExporter';
import { getDisplaySafeImageUrlSync } from '../../utils/blobSerialization';
import { useLazyContent } from '../../hooks/useLazyContent';
import { contentStore } from '../../utils/contentStore';
import { assetStore } from '../../utils/assetStore';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { isCanvasLocalCacheMode } from '../../utils/canvasStorageMode';
import { isOssPublicHttpUrl } from '../../utils/globalOssMaterial';
import { releaseTransientBlobUrlIfUnprotected } from '../../utils/helpers';
import {
    LOCAL_ASSET_REF_PREFIX,
    parseBareReferenceAssetId,
    parseLocalAssetRefUrl,
    resolveConnectedRefAssetId,
} from '../../utils/connectedReferenceStripUtils';
import {
    compareModeUsesSlider,
    comparePosFromClientX,
    countCompareIncoming,
    fitCompareStage,
    nudgeComparePos,
    readCompareMode,
    readComparePos,
    resolveCompareInputs,
    shouldHoldCompareDisplay,
    shouldShowCompareEmptyPlaceholder,
} from '../../utils/imageCompareLogic';
import { getCanvasZoomBandOpacity } from '../../utils/canvasZoomBandOpacity';
import { ImageCompareToolbar } from './ImageCompareToolbar';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


const CANVAS_NODE_PREFIX = 'canvas-node:';
const ASSET_PREFIX = '@asset:';

function parseCanvasNodeId(url: string): string | null {
    if (!url || !url.startsWith(CANVAS_NODE_PREFIX)) return null;
    return url.slice(CANVAS_NODE_PREFIX.length);
}

function parseAssetId(url: string): string | null {
    if (!url || !url.startsWith(ASSET_PREFIX)) return null;
    return url.slice(ASSET_PREFIX.length);
}

function isUnresolvedCompareSrc(url: string | undefined | null): boolean {
    const u = String(url || '').trim();
    if (!u) return true;
    if (isOssPublicHttpUrl(u) || /^https?:\/\//i.test(u)) return false;
    return (
        u.startsWith(CANVAS_NODE_PREFIX) ||
        u.startsWith(ASSET_PREFIX) ||
        u.startsWith(LOCAL_ASSET_REF_PREFIX) ||
        Boolean(parseBareReferenceAssetId(u))
    );
}

/** 与图片输入节点一致：超大 data URL 在 WebView 中无法作 img src，需转为 blob URL */
function toImgDisplayUrl(url: string): string {
    if (
        !url ||
        url.startsWith(CANVAS_NODE_PREFIX) ||
        url.startsWith(ASSET_PREFIX) ||
        url.startsWith(LOCAL_ASSET_REF_PREFIX)
    ) {
        return url;
    }
    if (url.startsWith('data:image') || (url.startsWith('data:') && url.includes('image/'))) {
        return getDisplaySafeImageUrlSync(url);
    }
    return url;
}

function trackBlobForRevoke(blobUrlsRef: React.MutableRefObject<string[]>, url: string, src: string) {
    const out = toImgDisplayUrl(url);
    if (src.startsWith('data:') && out.startsWith('blob:')) {
        blobUrlsRef.current.push(out);
        // 【内存】挂载期 blob 只增不减（卸载才 revoke）；加上限，逐出最旧（仍在 DOM 渲染的跳过）
        if (blobUrlsRef.current.length > 40) {
            const oldest = blobUrlsRef.current.shift();
            if (oldest && oldest.startsWith('blob:')) {
                releaseTransientBlobUrlIfUnprotected(oldest);
            }
        }
    }
    return out;
}

interface ImageCompareNodeInlineProps {
    node: CanvasNode;
    /** 对比节点恒定深色底，避免主题色干扰色彩判断 */
    isDark: boolean;
    updateNode: (id: string, updates: Partial<CanvasNode>) => void;
    getConnectedInputImages: (nodeId: string) => string[];
    nodes: CanvasNode[];
    connections?: Connection[];
    dataVersion?: number;
    nodeDirtyVersion?: number;
    /** 【简洁模式】当前是否处于简洁模式；为 true 时单击显示上游提示词面板 */
    isCompactMode?: boolean;
    /** 【简洁模式】单击时的回调 */
    onCompactModeImageClick?: (nodeId: string) => void;
    isSelected?: boolean;
    viewZoom?: number;
}

export const ImageCompareNodeInline: React.FC<ImageCompareNodeInlineProps> = ({
    node,
    updateNode,
    getConnectedInputImages,
    nodes,
    connections = [],
    dataVersion = 0,
    nodeDirtyVersion = 0,
    isDark,
    isCompactMode = false,
    onCompactModeImageClick,
    isSelected = false,
    viewZoom = 1,
}) => {
    useUiLanguage();
    const nodesRef = useRef(nodes);
    nodesRef.current = nodes;
    const nodeStageRef = useRef<HTMLDivElement>(null);
    const expandStageRef = useRef<HTMLDivElement>(null);
    const frameRef = useRef<HTMLDivElement>(null);
    const [expanded, setExpanded] = useState(false);
    const expandedRef = useRef(false);
    expandedRef.current = expanded;
    const nodeSettingsRef = useRef(node.settings);
    nodeSettingsRef.current = node.settings;

    const incomingCount = useMemo(
        () => countCompareIncoming(connections, node.id),
        [connections, node.id],
    );

    const compareConnectedImages = useMemo(() => {
        return getConnectedInputImages(node.id);
    }, [getConnectedInputImages, node.id, dataVersion, nodeDirtyVersion, incomingCount]);

    const swapped = Boolean(node.settings?.compareSwapped);
    const { left: raw1, right: raw2, hasSecond, extraCount } = useMemo(
        () => resolveCompareInputs(compareConnectedImages, swapped),
        [compareConnectedImages, swapped],
    );
    const holdDisplay = shouldHoldCompareDisplay(raw1, incomingCount);

    // OSS 公网链直接挂 <img>，避免 useOriginal 映射成会话 blob 后被回收导致裂图/看起来像断线
    const { content: lazy1, isLoading: loading1 } = useLazyContent(raw1, {
        shouldLoadContent: Boolean(raw1),
        nodeType: 'input-image',
        useOriginal: false,
        preferConstantDisplay: true,
        allowDirectOssUrl: true,
        canvasNodeId: node.id,
        ossMapPriority: 'high',
    });
    const { content: lazy2, isLoading: loading2 } = useLazyContent(hasSecond ? raw2 : raw1, {
        shouldLoadContent: Boolean(hasSecond ? raw2 : raw1),
        nodeType: 'input-image',
        useOriginal: false,
        preferConstantDisplay: true,
        allowDirectOssUrl: true,
        canvasNodeId: node.id,
        ossMapPriority: 'high',
    });

    // 显示用源：content_ref 时用懒加载结果，否则用原始 URL
    const source1 = lazy1 !== undefined ? lazy1 : (raw1 && contentStore.isContentRef(raw1) ? '' : raw1);
    const source2 = hasSecond
        ? (lazy2 !== undefined ? lazy2 : (raw2 && contentStore.isContentRef(raw2) ? '' : raw2))
        : source1;

    const hasCanvasSource =
        !!source1 &&
        (parseCanvasNodeId(source1) !== null ||
            (source2 && parseCanvasNodeId(source2) !== null));
    const hasAssetSource =
        !!source1 &&
        (parseAssetId(source1) !== null || (source2 && parseAssetId(source2) !== null));
    const hasLocalAssetSource =
        !!source1 &&
        (Boolean(parseLocalAssetRefUrl(source1)) ||
            Boolean(parseBareReferenceAssetId(source1)) ||
            Boolean(source2 && parseLocalAssetRefUrl(source2)) ||
            Boolean(source2 && parseBareReferenceAssetId(source2)) ||
            (isCanvasLocalCacheMode() &&
                (!!resolveConnectedRefAssetId(source1, undefined) ||
                    !!(source2 && resolveConnectedRefAssetId(source2, undefined)))));

    const [displayImg1, setDisplayImg1] = useState<string>('');
    const [displayImg2, setDisplayImg2] = useState<string>('');
    const [resolving, setResolving] = useState(false);
    const [fail1, setFail1] = useState(false);
    const [fail2, setFail2] = useState(false);
    const [ratio1, setRatio1] = useState<number | null>(null);
    const [ratio2, setRatio2] = useState<number | null>(null);
    const [stageSize, setStageSize] = useState<{
        width: number;
        height: number;
        leftWidth?: number;
        rightWidth?: number;
    } | null>(null);

    const blobUrlsRef = useRef<string[]>([]);
    const exportGenRef = useRef(0);

    const revokeDisplayBlobs = (keep: ReadonlySet<string> = new Set()) => {
        const next: string[] = [];
        blobUrlsRef.current.forEach((u) => {
            if (keep.has(u)) {
                next.push(u);
                return;
            }
            releaseTransientBlobUrlIfUnprotected(u);
        });
        blobUrlsRef.current = next;
    };

    useEffect(() => {
        return () => revokeDisplayBlobs();
    }, []);

    const canvasVersionKey = hasCanvasSource ? dataVersion : -1;

    useEffect(() => {
        if (!raw1) {
            if (holdDisplay) {
                setResolving(true);
                return;
            }
            revokeDisplayBlobs();
            setDisplayImg1('');
            setDisplayImg2('');
            setResolving(false);
            return;
        }

        // content_ref 仍在加载时，不覆盖已有显示
        if (source1 === '' || (source2 === '' && source1 !== source2)) {
            return;
        }

        const gen = ++exportGenRef.current;

        const resolveCanvas = async (url: string): Promise<string> => {
            const cid = parseCanvasNodeId(url);
            if (!cid) return toImgDisplayUrl(url);
            const list = nodesRef.current;
            const cn = list.find((n) => n.id === cid && n.type === 'canvas-node');
            const cd = cn?.settings?.canvasData as CanvasData | undefined;
            if (!cn || !cd) return url;
            try {
                const dataUrl = await drawCanvasToImage(
                    cd,
                    cn.width,
                    cn.height,
                    false,
                    true
                );
                if (!dataUrl) return url;
                const out = toImgDisplayUrl(dataUrl);
                if (dataUrl.startsWith('data:') && out.startsWith('blob:')) {
                    blobUrlsRef.current.push(out);
                }
                return out;
            } catch {
                return url;
            }
        };

        const resolveAsset = async (url: string): Promise<string> => {
            const aid = parseAssetId(url);
            if (!aid) return toImgDisplayUrl(url);
            try {
                const blobUrl = await assetStore.getAssetUrl(aid);
                return blobUrl || url;
            } catch {
                return url;
            }
        };

        /** 本地缓存：local-asset:// / 裸 assetId → 可给 <img> 的盘上路径或 blob（对齐参考条 / 分镜） */
        const resolveLocalAsset = async (url: string): Promise<string> => {
            const aid = resolveConnectedRefAssetId(url, undefined);
            if (!aid) return toImgDisplayUrl(url);
            try {
                await localCacheManager.ensureRestored();
                const syncHit =
                    localCacheManager.getCachedAssetUrlSync(aid) ||
                    localCacheManager.getCachedAssetUrlSync(`preview_${aid}`) ||
                    '';
                const { readLocalOriginalAssetAsUrl, resolveLocalCachedDisplayUrls } = await import(
                    '../../utils/historyLocalAssetResolve'
                );
                const original = await readLocalOriginalAssetAsUrl(aid);
                if (original && !isUnresolvedCompareSrc(original)) {
                    if (original.startsWith('blob:')) {
                        try {
                            const { registerDisplayUrlAssetId } = await import('../../utils/helpers');
                            registerDisplayUrlAssetId(original, aid);
                        } catch {
                            /* ignore */
                        }
                    }
                    return original;
                }
                const cached = await resolveLocalCachedDisplayUrls(aid, {
                    allowOriginalAsDisplay: true,
                });
                const fromCache = cached?.originalUrl || cached?.displayUrl || syncHit || '';
                if (fromCache && fromCache.startsWith('blob:')) {
                    try {
                        const { registerDisplayUrlAssetId } = await import('../../utils/helpers');
                        registerDisplayUrlAssetId(fromCache, aid);
                    } catch {
                        /* ignore */
                    }
                }
                return fromCache || '';
            } catch {
                return '';
            }
        };

        const resolveOne = async (url: string): Promise<string> => {
            if (parseCanvasNodeId(url)) return resolveCanvas(url);
            if (parseAssetId(url)) return resolveAsset(url);
            if (
                parseLocalAssetRefUrl(url) ||
                parseBareReferenceAssetId(url) ||
                (isCanvasLocalCacheMode() && resolveConnectedRefAssetId(url, undefined))
            ) {
                return resolveLocalAsset(url);
            }
            return trackBlobForRevoke(blobUrlsRef, url, url);
        };

        const needAsync = hasCanvasSource || hasAssetSource || hasLocalAssetSource;

        if (!needAsync) {
            const s1 = trackBlobForRevoke(blobUrlsRef, source1!, source1!);
            const s2 =
                source2 && source2 !== source1
                    ? trackBlobForRevoke(blobUrlsRef, source2, source2)
                    : s1;
            revokeDisplayBlobs(new Set([s1, s2].filter((u) => u.startsWith('blob:'))));
            setDisplayImg1(s1);
            setDisplayImg2(s2);
            setResolving(false);
            return;
        }

        // 本地缓存：先用同步轻壳顶住裂图，再异步换原图
        if (hasLocalAssetSource) {
            const syncPreview = (url: string): string => {
                const aid = resolveConnectedRefAssetId(url, undefined);
                if (!aid) return '';
                return (
                    localCacheManager.getCachedAssetUrlSync(aid) ||
                    localCacheManager.getCachedAssetUrlSync(`preview_${aid}`) ||
                    ''
                );
            };
            const p1 = syncPreview(source1);
            const p2 = source2 && source2 !== source1 ? syncPreview(source2) : p1;
            if (p1) setDisplayImg1((prev) => (prev && !isUnresolvedCompareSrc(prev) ? prev : p1));
            if (p2) setDisplayImg2((prev) => (prev && !isUnresolvedCompareSrc(prev) ? prev : p2));
        }

        setResolving(true);
        const timer = window.setTimeout(() => {
            if (gen !== exportGenRef.current) return;
            if (!hasLocalAssetSource) revokeDisplayBlobs();
            (async () => {
                try {
                    const [r1, r2] = await Promise.all([
                        resolveOne(source1),
                        resolveOne(source2 || source1),
                    ]);
                    if (gen !== exportGenRef.current) return;
                    if (r1) setDisplayImg1(r1);
                    if (r2 || r1) setDisplayImg2(r2 || r1);
                } finally {
                    if (gen === exportGenRef.current) setResolving(false);
                }
            })();
        }, hasLocalAssetSource ? 0 : 200);

        return () => {
            clearTimeout(timer);
        };
    }, [raw1, source1, source2, hasCanvasSource, hasAssetSource, hasLocalAssetSource, canvasVersionKey, holdDisplay]);

    useEffect(() => {
        setFail1(false);
    }, [displayImg1]);

    useEffect(() => {
        setFail2(false);
    }, [displayImg2]);

    const rememberRatio = (which: 1 | 2) => (e: React.SyntheticEvent<HTMLImageElement>) => {
        const img = e.currentTarget;
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
            const next = img.naturalWidth / img.naturalHeight;
            if (which === 1) setRatio1(next);
            else setRatio2(next);
        }
    };

    const compareMode = readCompareMode(node.settings);
    const tapShowB = Boolean(node.settings?.compareTapShowB);
    const showSlider = compareModeUsesSlider(compareMode);

    useEffect(() => {
        const el = frameRef.current;
        if (!el) return;
        const apply = (w: number, h: number) => {
            if (compareMode === 'sideBySide') {
                setStageSize({ width: w, height: h });
                return;
            }
            const ratio = compareMode === 'tap' && tapShowB ? (ratio2 ?? ratio1) : ratio1;
            setStageSize(ratio ? fitCompareStage(w, h, ratio) : { width: w, height: h });
        };
        apply(el.clientWidth, el.clientHeight);
        const ro = new ResizeObserver((entries) => {
            const box = entries[0]?.contentRect;
            apply(box?.width || el.clientWidth, box?.height || el.clientHeight);
        });
        ro.observe(el);
        return () => ro.disconnect();
    }, [ratio1, ratio2, compareMode, tapShowB, raw1]);
    const canvasZoomMediaOpacity = getCanvasZoomBandOpacity(viewZoom);

    const persistCompareMode = useCallback((next: ReturnType<typeof readCompareMode>) => {
        updateNode(node.id, { settings: { ...nodeSettingsRef.current, compareMode: next } });
    }, [node.id, updateNode]);

    const committedPos = readComparePos(node.settings);
    const [dragPos, setDragPos] = useState<number | null>(null);
    const [isCompareDragging, setIsCompareDragging] = useState(false);
    const comparePos = dragPos ?? committedPos;
    const dragPosRef = useRef<number | null>(null);
    const pendingRef = useRef<number | null>(null);
    const rafRef = useRef<number | null>(null);
    const comparePosRef = useRef(comparePos);
    comparePosRef.current = comparePos;

    const persistComparePos = useCallback((next: number) => {
        if (Math.abs(next - readComparePos(nodeSettingsRef.current)) < 0.1) return;
        updateNode(node.id, { settings: { ...nodeSettingsRef.current, comparePos: next } });
    }, [node.id, updateNode]);

    const flushFrame = useCallback(() => {
        rafRef.current = null;
        if (pendingRef.current == null) return;
        dragPosRef.current = pendingRef.current;
        setDragPos(pendingRef.current);
    }, []);

    const posFromEventX = useCallback((clientX: number): number | null => {
        const container = expandedRef.current ? expandStageRef.current : nodeStageRef.current;
        if (!container) return null;
        return comparePosFromClientX(clientX, container.getBoundingClientRect(), comparePosRef.current);
    }, []);

    const handleMove = useCallback((clientX: number) => {
        const next = posFromEventX(clientX);
        if (next == null || pendingRef.current === next) return;
        pendingRef.current = next;
        if (rafRef.current == null) {
            rafRef.current = requestAnimationFrame(flushFrame);
        }
    }, [posFromEventX, flushFrame]);

    const endDrag = useCallback(() => {
        setIsCompareDragging(false);
        if (rafRef.current != null) {
            cancelAnimationFrame(rafRef.current);
            rafRef.current = null;
        }
        const finalPos = pendingRef.current ?? dragPosRef.current;
        pendingRef.current = null;
        dragPosRef.current = null;
        setDragPos(null);
        if (finalPos == null) return;
        persistComparePos(finalPos);
    }, [persistComparePos]);

    const beginCompareDrag = useCallback((clientX: number) => {
        const next = posFromEventX(clientX) ?? comparePosRef.current;
        pendingRef.current = next;
        dragPosRef.current = next;
        setDragPos(next);
        setIsCompareDragging(true);
    }, [posFromEventX]);

    useEffect(() => {
        if (!isCompareDragging) return;

        const onMouseMove = (e: MouseEvent) => handleMove(e.clientX);
        const onTouchMove = (e: TouchEvent) => {
            const t = e.touches[0];
            if (!t) return;
            if (e.cancelable) e.preventDefault();
            handleMove(t.clientX);
        };
        const onEnd = () => endDrag();

        window.addEventListener('mousemove', onMouseMove);
        window.addEventListener('mouseup', onEnd, true);
        window.addEventListener('touchmove', onTouchMove, { passive: false });
        window.addEventListener('touchend', onEnd, true);
        window.addEventListener('touchcancel', onEnd, true);
        return () => {
            window.removeEventListener('mousemove', onMouseMove);
            window.removeEventListener('mouseup', onEnd, true);
            window.removeEventListener('touchmove', onTouchMove);
            window.removeEventListener('touchend', onEnd, true);
            window.removeEventListener('touchcancel', onEnd, true);
        };
    }, [isCompareDragging, handleMove, endDrag]);

    useEffect(() => () => {
        if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    }, []);

    useEffect(() => {
        if (!expanded) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setExpanded(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [expanded]);

    const isLoadingRef = (loading1 || loading2) && (contentStore.isContentRef(raw1) || (raw2 && contentStore.isContentRef(raw2)));

    const handleSliderMouseDown = (e: React.MouseEvent<HTMLButtonElement>) => {
        if (e.button !== 0) return;
        e.stopPropagation();
        e.preventDefault();
        beginCompareDrag(e.clientX);
    };

    const handleSliderTouchStart = (e: React.TouchEvent<HTMLButtonElement>) => {
        const t = e.touches?.[0];
        if (!t) return;
        e.stopPropagation();
        beginCompareDrag(t.clientX);
    };

    const handleSliderKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
        const step = e.shiftKey ? 10 : 1;
        let next: number | null = null;
        if (e.key === 'ArrowLeft') next = nudgeComparePos(comparePos, -step);
        else if (e.key === 'ArrowRight') next = nudgeComparePos(comparePos, step);
        else if (e.key === 'Home') next = 0;
        else if (e.key === 'End') next = 100;
        else return;
        e.preventDefault();
        e.stopPropagation();
        persistComparePos(next);
    };

    const toggleSwap = (e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        updateNode(node.id, {
            settings: { ...nodeSettingsRef.current, compareSwapped: !swapped },
        });
    };

    const toggleTapSide = (e: React.MouseEvent) => {
        e.stopPropagation();
        e.preventDefault();
        updateNode(node.id, {
            settings: { ...nodeSettingsRef.current, compareTapShowB: !tapShowB },
        });
    };

    if (shouldShowCompareEmptyPlaceholder(raw1, incomingCount)) {
        return (
            <div className="w-full h-full flex flex-col items-center justify-center text-zinc-500 bg-[#1f1f1f]/50 rounded-lg border border-zinc-800 border-dashed pointer-events-none">
                <SplitSquareHorizontal size={24} className="mb-2 opacity-50" />
                <span className="text-xs font-medium">{tUi("连接图片以对比")}</span>
            </div>
        );
    }

    const show1 = Boolean(displayImg1) && !isUnresolvedCompareSrc(displayImg1) && !fail1;
    const show2 = Boolean(displayImg2) && !isUnresolvedCompareSrc(displayImg2) && !fail2;
    const inputBroken = (fail1 && !show1) || (fail2 && !show2);

    const renderMedia = () => {
        if (compareMode === 'tap') {
            const usingB = tapShowB && show2;
            const src = usingB ? displayImg2 : displayImg1;
            const visible = usingB ? show2 : show1;
            return (
                <>
                    {visible && (
                        <img
                            src={src}
                            decoding="async"
                            className="absolute inset-0 h-full w-full object-contain pointer-events-none"
                            draggable={false}
                            alt=""
                            onLoad={rememberRatio(usingB ? 2 : 1)}
                            onError={() => (usingB ? setFail2(true) : setFail1(true))}
                        />
                    )}
                    <button
                        type="button"
                        className="absolute inset-0 z-20 cursor-pointer bg-transparent border-0 p-0"
                        aria-label={tUi("点按切换对比图")}
                        onClick={toggleTapSide}
                        onMouseDown={(e) => e.stopPropagation()}
                    />
                </>
            );
        }
        if (compareMode === 'sideBySide') {
            return (
                <div className="absolute inset-0 flex items-center justify-center gap-0 pointer-events-none">
                    <div className="relative flex h-full min-w-0 flex-1 items-center justify-center overflow-hidden">
                        {show1 && (
                            <img
                                src={displayImg1}
                                decoding="async"
                                className="block max-h-full max-w-full object-contain"
                                draggable={false}
                                alt=""
                                onLoad={rememberRatio(1)}
                                onError={() => setFail1(true)}
                            />
                        )}
                    </div>
                    <div className="relative flex h-full min-w-0 flex-1 items-center justify-center overflow-hidden">
                        {show2 && (
                            <img
                                src={displayImg2}
                                decoding="async"
                                className="block max-h-full max-w-full object-contain"
                                draggable={false}
                                alt=""
                                onLoad={rememberRatio(2)}
                                onError={() => setFail2(true)}
                            />
                        )}
                    </div>
                </div>
            );
        }
        return (
            <>
                {show1 && (
                    <div
                        className="absolute inset-0 w-full h-full overflow-hidden pointer-events-none select-none"
                        style={compareMode === 'slider' ? { clipPath: `inset(0 ${100 - comparePos}% 0 0)` } : undefined}
                    >
                        <img
                            src={displayImg1}
                            decoding="async"
                            className="absolute inset-0 w-full h-full object-cover"
                            draggable={false}
                            alt=""
                            onLoad={rememberRatio(1)}
                            onError={() => setFail1(true)}
                        />
                    </div>
                )}
                {show2 && (
                    <div
                        className="absolute inset-0 w-full h-full overflow-hidden pointer-events-none select-none"
                        style={
                            compareMode === 'slider'
                                ? { clipPath: `inset(0 0 0 ${comparePos}%)` }
                                : compareMode === 'overlay'
                                  ? { opacity: comparePos / 100 }
                                  : undefined
                        }
                    >
                        <img
                            src={displayImg2}
                            decoding="async"
                            className="absolute inset-0 w-full h-full object-cover"
                            draggable={false}
                            alt=""
                            onLoad={rememberRatio(2)}
                            onError={() => setFail2(true)}
                        />
                    </div>
                )}
            </>
        );
    };

    const renderSlider = () =>
        showSlider ? (
            <>
                <div
                    className="absolute bottom-0 top-0 z-10 pointer-events-none"
                    style={{ left: `${comparePos}%` }}
                >
                    <div
                        className="absolute bottom-0 top-0 w-0.5 bg-white shadow-[0_0_8px_rgba(0,0,0,0.55)]"
                        style={{ left: '-1px' }}
                    />
                    <div className="absolute left-1/2 top-1/2 flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 border-white/85 bg-black/40 shadow-xl backdrop-blur-sm transition-transform group-hover:scale-105">
                        <div className="flex items-center gap-0.5 text-[10px] font-bold text-white">
                            <span>&lt;</span>
                            <span>&gt;</span>
                        </div>
                    </div>
                </div>
                <button
                    type="button"
                    data-image-compare-slider="1"
                    role="slider"
                    tabIndex={0}
                    aria-label={compareMode === 'overlay' ? tUi("叠加不透明度") : tUi("对比分割位置")}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(comparePos)}
                    className="absolute bottom-0 top-0 z-20 w-8 -translate-x-1/2 cursor-ew-resize touch-none bg-transparent border-0 p-0 pointer-events-auto"
                    style={{ left: `${comparePos}%` }}
                    onMouseDown={handleSliderMouseDown}
                    onTouchStart={handleSliderTouchStart}
                    onKeyDown={handleSliderKeyDown}
                    onClick={(e) => e.stopPropagation()}
                />
            </>
        ) : null;

    const renderBadges = () => (
        <>
            {compareMode !== 'tap' && (
                <div className="absolute bottom-2 left-2 bg-black/70 text-white text-[10px] font-medium px-2 py-0.5 rounded border border-white/10 pointer-events-none">
                    {tUi("原始")}</div>
            )}
            {compareMode === 'tap' ? (
                <button
                    type="button"
                    title={tapShowB ? tUi("当前：生成（点按切换）") : tUi("当前：原始（点按切换）")}
                    className="nodrag absolute bottom-2 right-2 z-30 flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white pointer-events-auto"
                    onClick={toggleTapSide}
                    onMouseDown={(e) => e.stopPropagation()}
                >
                    <Eye size={14} />
                </button>
            ) : (
                <div className={`absolute bottom-2 right-2 text-white text-[10px] font-medium px-2 py-0.5 rounded border border-white/10 pointer-events-none ${
                    hasSecond ? 'bg-blue-600/80' : 'bg-amber-600/80'
                }`}>
                    {hasSecond ? (compareMode === 'overlay' ? `${Math.round(comparePos)}%` : tUi("生成")) : tUi("需要第 2 路")}
                </div>
            )}
        </>
    );

    const renderStageChrome = () => (
        <>
            <div
                className="absolute inset-0 opacity-20 pointer-events-none"
                style={{
                    backgroundImage:
                        'conic-gradient(#333 90deg, transparent 90deg), conic-gradient(transparent 90deg, #333 90deg)',
                    backgroundSize: '20px 20px',
                    backgroundPosition: '0 0, 10px 10px',
                }}
            />
            {(resolving || isLoadingRef || holdDisplay) && (!show1 || !show2) && (
                <div className="absolute inset-0 flex items-center justify-center z-10 bg-black/30 pointer-events-none">
                    <span className="text-[10px] text-zinc-400">
                        {hasLocalAssetSource
                            ? tUi("正在加载本地图片…")
                            : holdDisplay
                              ? tUi("正在同步连线图片…")
                              : resolving
                                ? tUi("正在生成画板预览…")
                                : tUi("正在加载原图…")}
                    </span>
                </div>
            )}
            {inputBroken && (
                <div className="absolute inset-0 flex items-center justify-center z-10 bg-black/30 pointer-events-none">
                    <span className="text-[10px] text-zinc-400">{tUi("该输入不是图片")}</span>
                </div>
            )}
        </>
    );

    return (
        <div
            className={`relative w-full h-full overflow-visible group rounded-lg select-none ${
                isCompareDragging ? 'cursor-ew-resize' : ''
            }`}
            onClick={(e) => {
                if (isCompactMode && !e.ctrlKey && !e.metaKey) {
                    onCompactModeImageClick?.(node.id);
                    e.stopPropagation();
                }
            }}
        >
            {isSelected && (
                <ImageCompareToolbar
                    isSelected={isSelected}
                    isDark={isDark}
                    canvasZoomMediaOpacity={canvasZoomMediaOpacity}
                    mode={compareMode}
                    onModeChange={persistCompareMode}
                    onFullscreen={(e) => {
                        e.stopPropagation();
                        setExpanded(true);
                    }}
                />
            )}
            <div className="relative h-full w-full min-h-0 min-w-0 overflow-hidden rounded-2xl border border-zinc-800 bg-[#09090b] pointer-events-auto">
                <div ref={frameRef} className="absolute inset-0 flex items-center justify-center overflow-hidden pointer-events-none">
                    <div
                        ref={nodeStageRef}
                        className="relative max-h-full max-w-full overflow-hidden"
                        style={
                            stageSize && stageSize.width > 0 && stageSize.height > 0
                                ? { width: stageSize.width, height: stageSize.height }
                                : { width: '100%', height: '100%' }
                        }
                    >
                        {renderStageChrome()}
                        {renderMedia()}
                        {renderSlider()}
                        {renderBadges()}
                    </div>
                </div>
                {!hasSecond && incomingCount < 2 && (
                    <div className="absolute top-2 left-1/2 z-30 -translate-x-1/2 rounded bg-black/70 px-2 py-0.5 text-[10px] font-medium text-zinc-300 border border-white/10 pointer-events-none">
                        {tUi("再连接一张图片开始对比")}</div>
                )}
                {hasSecond && (
                    <button
                        type="button"
                        title={tUi("交换左右")}
                        className="nodrag absolute top-2 right-2 z-30 flex h-6 w-6 items-center justify-center rounded-md border border-white/15 bg-black/55 text-white/90 pointer-events-auto hover:bg-black/75"
                        onClick={toggleSwap}
                        onMouseDown={(e) => e.stopPropagation()}
                    >
                        <ArrowLeftRight size={12} />
                    </button>
                )}
                {extraCount > 0 && (
                    <div className="absolute top-2 left-2 z-30 rounded bg-black/70 px-1.5 py-0.5 text-[10px] font-medium text-zinc-300 border border-white/10 pointer-events-none">
                        +{extraCount}
                    </div>
                )}
            </div>
            {expanded && typeof document !== 'undefined' && createPortal(
                <div
                    className="fixed inset-0 z-[400] bg-black/92"
                    onMouseDown={(e) => {
                        if (e.target === e.currentTarget) setExpanded(false);
                    }}
                    onKeyDown={(e) => {
                        if (e.key === 'Escape') setExpanded(false);
                    }}
                >
                    <button
                        type="button"
                        className="absolute right-4 top-4 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
                        aria-label={tUi("关闭全屏")}
                        onClick={() => setExpanded(false)}
                    >
                        <X size={18} />
                    </button>
                    <div className="absolute inset-10 overflow-hidden rounded-xl border border-white/10 bg-[#09090b]">
                        <div ref={expandStageRef} className="relative h-full w-full overflow-hidden">
                            {renderStageChrome()}
                            {renderMedia()}
                            {renderSlider()}
                            {renderBadges()}
                        </div>
                    </div>
                </div>,
                document.body,
            )}
        </div>
    );
};

export default ImageCompareNodeInline;
