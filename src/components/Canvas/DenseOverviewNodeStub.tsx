/**
 * 密集远距概览：单层真实缩略图轻壳，替代完整 CanvasNodeWrapper。
 * 平移时只合成一个 div + 64px 缩略图，保留内容辨识度且避免 200+ 完整节点树参与合成。
 */
import React, { memo, useCallback, useLayoutEffect, useRef } from 'react';
import type { CanvasNode } from '../../types';
import { isExpandedCompactResultNode } from '../../utils/compactGenVersions';
import type { NodeCallbacks } from '../../hooks/useNodeCallbacks';
import {
    DENSE_MEDIA_MICRO_THUMB_EDGE,
    getDenseOverviewStubBackground,
    getTableBatchFanSnapshot,
} from '../../utils/denseMediaOverview';
import { getCanvasNodeThumbSyncUrl, getInputImageNodeMediaType } from '../../utils/canvasNodeThumbUrl';
import { getRememberedCanvasNodeMediaSrc } from '../../utils/canvasNodeMediaMemory';
import { resolveOssCanvasThumbFixedEdgeUrl } from '../../utils/ossThumbLodUrl';
import { rememberDecodedOssVariant } from '../../utils/useOssCanvasThumbLodUrl';
import {
    fetchOssDiskL2DisplayUrl,
    lookupOssDiskL2DisplayUrl,
    peekOssDiskL2DisplayUrl,
} from '../../utils/ossDiskLruCache';
import { cacheCanvasThumbSnapshot, canvasThumbSnapshotKey, getCanvasThumbSnapshot } from '../../utils/canvasThumbSnapshot';
import { getLatestCanvasView } from '../../utils/canvasDragState';
import { getCanvasNodeDragLivePosition } from '../../utils/canvasNodeDragLive';
import { getBoxSelectDragGroupAnchor, restoreBoxSelectDragGroupBeforeUnmount, shouldFreezeBoxSelectDragGroupAnchor } from '../../utils/boxSelectDragGroupLayer';
import { writeCanvasNodeHoverChrome } from '../../utils/canvasNodeHoverChrome';
import { startCompactGenPromptAutoOpenClick } from '../../utils/compactGenPromptAutoOpen';
import { preloadGenImageVideoNodeChunks } from '../nodes/genImageVideo/GenImageVideoNodeRouter';
import { loadCoreNodesGroup } from '../nodes/nodeGroups/lazyNodeGroups';
import { TableBatchFan } from '../nodes/genImageVideo/TableBatchGenPanel';
import { resolveDenseOverviewHeaderLabel } from './nodeTitleLabels';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';
import { resolveDenseOverviewIconKey } from './denseOverviewLabelIcons';
import {
    removeDenseOverviewLabel,
    setDenseOverviewLabelHover,
    upsertDenseOverviewLabel,
} from './denseOverviewLabelRegistry';
import {
    hidesOutputConnector,
    hidesSideConnectorsForNode,
    isStandaloneCanvasNode,
} from './canvasNodeChromePolicy';
import { useConnectorGesture } from './useConnectorGesture';
import { useConnectorMagnet } from './useConnectorMagnet';
import { setConnectorScaleActive } from './canvasConnectorScale';
import { HANDLE_PROXIMITY } from '../../utils/canvasNodeConnectorFollow';
import './DenseOverviewNodeStub.css';
import { Play } from 'lucide-react';
import {
    SeekIcon,
    WAVE_BAR_COUNT,
    WAVE_BAR_PX,
    WAVE_BAR_RADIUS_PX,
    WAVE_PLACEHOLDER_AMP,
    WAVE_STEP_PX,
    waveBarDisplayAmp,
    waveBarFill,
    waveBarOpacity,
} from '../UI/AudioStripPlayer';
import { GenerationNodeOverlay } from '../UI/GenerationNodeOverlay';
import { fallbackPeaks, getCachedWaveformPeaks, normalizePeaksForDisplay } from '../../utils/audioWaveformPeaks';
import { isNodeGeneratingVisualActive } from '../../utils/canvasNodeGeneratingVisual';
import { useNodeRuntimeGenerating } from '../../stores/taskRuntimeStore';

/**
 * 远景轻壳图像并发加载队列：
 * 缩放到 zoom <= 0.45 挂载 200+ 个远景节点时，限制同帧并发 Image 拉取与 createImageBitmap 解码数，
 * 并在节点卸载时立即移除排队或中止在途下载（置空 src），避免百级并发解码卡死主线程。
 */
const MAX_OVERVIEW_IMAGE_LOAD_CONCURRENCY = 8;
let overviewImageLoadActive = 0;
type OverviewImageLoadTask = {
    src: string;
    started: boolean;
    cancelled: boolean;
    img: HTMLImageElement | null;
    waiters: Set<(img: HTMLImageElement) => void>;
};
const overviewImageLoadQueue: OverviewImageLoadTask[] = [];
const overviewImageLoadByUrl = new Map<string, OverviewImageLoadTask>();

function pumpOverviewImageLoadQueue(): void {
    while (
        overviewImageLoadActive < MAX_OVERVIEW_IMAGE_LOAD_CONCURRENCY &&
        overviewImageLoadQueue.length > 0
    ) {
        const task = overviewImageLoadQueue.shift()!;
        if (task.cancelled || task.waiters.size === 0) {
            overviewImageLoadByUrl.delete(task.src);
            continue;
        }
        task.started = true;
        overviewImageLoadActive += 1;
        const img = new Image();
        img.decoding = 'async';
        task.img = img;
        let settled = false;
        const finish = (ok: boolean) => {
            if (settled) return;
            settled = true;
            task.cancelled = true;
            overviewImageLoadByUrl.delete(task.src);
            task.img = null;
            img.onload = null;
            img.onerror = null;
            overviewImageLoadActive = Math.max(0, overviewImageLoadActive - 1);
            if (ok && img.naturalWidth && img.naturalHeight) {
                const waiters = [...task.waiters];
                task.waiters.clear();
                for (const cb of waiters) cb(img);
            } else {
                task.waiters.clear();
            }
            pumpOverviewImageLoadQueue();
        };
        img.onload = () => finish(true);
        img.onerror = () => finish(false);
        img.src = task.src;
    }
}

function enqueueOverviewImageLoad(
    src: string,
    onReady: (img: HTMLImageElement) => void,
): () => void {
    let task = overviewImageLoadByUrl.get(src);
    if (!task) {
        task = { src, started: false, cancelled: false, img: null, waiters: new Set() };
        overviewImageLoadByUrl.set(src, task);
        overviewImageLoadQueue.push(task);
    }
    task.waiters.add(onReady);
    pumpOverviewImageLoadQueue();
    return () => {
        if (task.cancelled) return;
        task.waiters.delete(onReady);
        if (task.waiters.size > 0) return;
        task.cancelled = true;
        overviewImageLoadByUrl.delete(src);
        const idx = overviewImageLoadQueue.indexOf(task);
        if (idx >= 0) {
            overviewImageLoadQueue.splice(idx, 1);
            return;
        }
        if (task.img) {
            const img = task.img;
            task.img = null;
            img.onload = null;
            img.onerror = null;
            try { img.src = ''; } catch { /* ignore */ }
            if (task.started) {
                overviewImageLoadActive = Math.max(0, overviewImageLoadActive - 1);
            }
            pumpOverviewImageLoadQueue();
        }
    };
}

/**
 * 远景音频轻壳：静态复刻 AudioStripPlayer 的停止态外观（波形 + 播放头 + 控件）。
 * 无 <video>、无监听、无 RAF；波形只读已解码缓存，缺省走与播放器相同的确定性占位。
 */
const AudioStubPreview = memo(function AudioStubPreview({
    seedUrl,
    width,
    isDark,
}: {
    seedUrl: string;
    width: number;
    isDark: boolean;
}) {
    const peaks = React.useMemo(
        () =>
            normalizePeaksForDisplay(
                getCachedWaveformPeaks(seedUrl, WAVE_BAR_COUNT) ?? fallbackPeaks(seedUrl || 'audio', WAVE_BAR_COUNT),
            ),
        [seedUrl],
    );
    // 只画节点宽度内可见的条，两侧各多 1 根
    const sidePad = Math.ceil(width / 2 / WAVE_STEP_PX) + 1;
    const bars: React.ReactNode[] = [];
    for (let logical = -sidePad; logical <= sidePad; logical++) {
        // 停止态 progress=0：播放头左侧为已播放区的占位点，右侧为未播放的真实波形
        const played = logical < 0;
        const inAudio = logical >= 0 && logical < peaks.length;
        const amp = waveBarDisplayAmp(inAudio ? peaks[logical] ?? WAVE_PLACEHOLDER_AMP : WAVE_PLACEHOLDER_AMP, logical);
        bars.push(
            <div
                key={logical}
                className="shrink-0"
                style={{
                    width: WAVE_BAR_PX,
                    height: Math.max(2, Math.round(amp * 120 * 0.8)),
                    marginRight: WAVE_STEP_PX - WAVE_BAR_PX,
                    borderRadius: WAVE_BAR_RADIUS_PX,
                    background: waveBarFill(Math.abs(logical) % 2 === 1, isDark),
                    opacity: waveBarOpacity(amp, played, isDark),
                }}
            />,
        );
    }
    const waveSurface = `var(--design-surface, ${isDark ? '#1f1f1f' : '#f3f3f3'})`;
    const playheadColor = `var(--studio-design-accent, ${isDark ? '#38bdf8' : '#0284c7'})`;
    return (
        <div
            className={`absolute inset-0 flex flex-col overflow-hidden rounded-2xl ${isDark ? 'bg-[#1f1f1f]' : 'bg-[#f3f3f3]'}`}
            aria-hidden
        >
            <div className="relative mt-4 flex min-h-0 w-full flex-1 items-center justify-center">
                <div
                    className="absolute inset-0 z-20"
                    style={{ background: `linear-gradient(to right, ${waveSurface} 0%, transparent 15%, transparent 85%, ${waveSurface} 100%)` }}
                />
                <div className="relative z-10 h-[120px] w-full overflow-hidden">
                    <div
                        className="absolute inset-y-0 left-1/2 flex items-center"
                        style={{ transform: `translateX(${-sidePad * WAVE_STEP_PX}px)` }}
                    >
                        {bars}
                    </div>
                    <div className="absolute inset-y-[10%] left-1/2 z-30 flex -translate-x-1/2 flex-col items-center px-1">
                        <svg width="10" height="6" viewBox="0 0 10 6" className="shrink-0">
                            <path d="M0 0h10L5 6z" fill={playheadColor} />
                        </svg>
                        <div className="w-0.5 flex-1 rounded-full" style={{ backgroundColor: playheadColor }} />
                    </div>
                </div>
            </div>
            <div className="flex shrink-0 items-center justify-center gap-6 pb-4 pt-2">
                <span className={`flex h-6 w-6 items-center justify-center ${isDark ? 'text-[#808080]' : 'text-zinc-500'}`}>
                    <SeekIcon direction="back" />
                </span>
                <span
                    className={`flex h-9 w-9 items-center justify-center rounded-full ${
                        isDark ? 'bg-[#e5e5e5] text-[#1a1a1a]' : 'bg-zinc-900 text-white'
                    }`}
                >
                    <Play size={16} className="ml-0.5" fill="currentColor" />
                </span>
                <span className={`flex h-6 w-6 items-center justify-center ${isDark ? 'text-[#808080]' : 'text-zinc-500'}`}>
                    <SeekIcon direction="forward" />
                </span>
            </div>
        </div>
    );
});

export interface DenseOverviewNodeStubProps {
    node: CanvasNode;
    isDark: boolean;
    isSelected?: boolean;
    /** 折叠叠卡成员：远景不画类型标签，避免同一堆叠出多个 Image */
    hideHeaderLabel?: boolean;
    onMouseDown: (e: React.MouseEvent) => void;
    onMouseUp: (e: React.MouseEvent) => void;
    connectorCallbacks?: Pick<NodeCallbacks, 'onStartConnectFromInput' | 'onStartConnectFromOutput' | 'onBeginConnectGesture'>;
    onHideConnectionDial?: () => void;
    isNodeDragging?: boolean;
}

/**
 * 远景缩略图绘制队列：松手后几十个轻壳同时 onload，原来每个都在自己的回调里同步 drawImage
 * 原图两次，实测叠成一个 50ms+ 长任务。改为按帧排队，每帧最多用 4ms。
 */
const THUMB_PAINT_FRAME_BUDGET_MS = 4;
const thumbPaintQueue: Array<() => void> = [];
let thumbPaintRaf = 0;

function flushThumbPaintQueue(): void {
    thumbPaintRaf = 0;
    const start = performance.now();
    while (thumbPaintQueue.length > 0) {
        thumbPaintQueue.shift()!();
        if (performance.now() - start >= THUMB_PAINT_FRAME_BUDGET_MS) break;
    }
    if (thumbPaintQueue.length > 0) thumbPaintRaf = requestAnimationFrame(flushThumbPaintQueue);
}

function scheduleThumbPaint(task: () => void): void {
    thumbPaintQueue.push(task);
    if (!thumbPaintRaf) thumbPaintRaf = requestAnimationFrame(flushThumbPaintQueue);
}

/** cover 裁切 + 缩到目标尺寸，交给 createImageBitmap 在解码线程完成；不支持时回退到主线程绘制。 */
async function decodeCoverBitmap(
    image: HTMLImageElement,
    dstW: number,
    dstH: number,
): Promise<CanvasImageSource> {
    const srcW = image.naturalWidth, srcH = image.naturalHeight;
    if (typeof createImageBitmap !== 'function') return image;
    const scale = Math.max(dstW / srcW, dstH / srcH);
    const cropW = Math.min(srcW, dstW / scale), cropH = Math.min(srcH, dstH / scale);
    try {
        return await createImageBitmap(image, (srcW - cropW) / 2, (srcH - cropH) / 2, cropW, cropH, {
            resizeWidth: dstW,
            resizeHeight: dstH,
            resizeQuality: 'high',
        });
    } catch {
        return image;
    }
}

/** cover 缩放绘制（与原 Image 路径逐像素一致） */
function drawCoverInto(
    ctx: CanvasRenderingContext2D,
    src: CanvasImageSource,
    srcW: number,
    srcH: number,
    dstW: number,
    dstH: number,
): void {
    const scale = Math.max(dstW / srcW, dstH / srcH);
    const drawW = srcW * scale;
    const drawH = srcH * scale;
    ctx.drawImage(src, (dstW - drawW) / 2, (dstH - drawH) / 2, drawW, drawH);
}

function DenseOverviewNodeStubComponent({
    node,
    isDark,
    isSelected = false,
    hideHeaderLabel = false,
    onMouseDown,
    onMouseUp,
    connectorCallbacks,
    onHideConnectionDial,
    isNodeDragging = false,
}: DenseOverviewNodeStubProps) {
    useUiLanguage();
    const runtimeGenerating = useNodeRuntimeGenerating(node.id);
    const generating =
        runtimeGenerating ||
        node.isGenerating === true ||
        (node.settings as { isGenerating?: boolean } | undefined)?.isGenerating === true ||
        isNodeGeneratingVisualActive(node.id);
    const w = node.width ?? 260;
    const h = node.height ?? 200;
    const isAudioNode = getInputImageNodeMediaType(node) === 'audio';
    const thumbnailSrc = isAudioNode
        ? ''
        // 轻壳画布固定 128px，源图也固定这一档；跟随实时缩放会在缩放途中换地址、重新解码重绘。
        : resolveOssCanvasThumbFixedEdgeUrl(
              getCanvasNodeThumbSyncUrl(node) || getRememberedCanvasNodeMediaSrc(node.id),
              DENSE_MEDIA_MICRO_THUMB_EDGE,
          );
    // 与 CanvasInputImageThumb 的波形源一致：优先 settings.audioUrl（远程），否则 content
    const audioSettingsUrl = (node.settings as { audioUrl?: unknown } | undefined)?.audioUrl;
    const audioSeedUrl = isAudioNode
        ? (typeof audioSettingsUrl === 'string' && /^https?:\/\//i.test(audioSettingsUrl)
              ? audioSettingsUrl
              : String(node.content || ''))
        : '';
    /**
     * 图片节点的表格批量分发：快照只是一串 i/b/d/f，轻量 SVG 即可画出扇出图。
     * 远景不能把它压成灰砖——那正是用户判断「这一批跑到哪了」的唯一依据。
     */
    // 与 CanvasNodeWrapper 一致：有批量快照就画扇出图，优先级高于节点缩略图
    const tableBatchSnapshot = getTableBatchFanSnapshot(node);
    /**
     * 无内容节点（还没出结果的生成节点、空视频/图片输入）：远景不再铺实心灰砖。
     * 保留标题与描边，能选中、能连线、能看出位置，但不抢视觉。
     */
    const isEmptyStub = !isAudioNode && !thumbnailSrc && !tableBatchSnapshot;
    /** 远景轻壳不挂完整节点。生成中改铺与近看相同的生产动画，避免本地缓存没有缩略图时只剩灰块。 */
    const showGeneratingSurface = generating && !isAudioNode && !tableBatchSnapshot;
    const headerLabel = resolveDenseOverviewHeaderLabel(node);
    const labelText = hideHeaderLabel || !headerLabel ? '' : headerLabel;
    const labelIconKey = labelText ? resolveDenseOverviewIconKey(node) : null;
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const nodeRef = useRef<HTMLDivElement | null>(null);
    const inputConnectorHitRef = useRef<HTMLButtonElement | null>(null);
    const outputConnectorHitRef = useRef<HTMLButtonElement | null>(null);
    const isExpandedCompactResults = isExpandedCompactResultNode(node);
    const showSideConnectors = Boolean(
        connectorCallbacks &&
            !isStandaloneCanvasNode(node.type) &&
            !hidesSideConnectorsForNode(node),
    );
    useLayoutEffect(() => {
        const el = nodeRef.current;
        return () => {
            restoreBoxSelectDragGroupBeforeUnmount(node.id, el);
        };
    }, [node.id]);
    useLayoutEffect(() => {
        const inputEl = inputConnectorHitRef.current;
        const outputEl = outputConnectorHitRef.current;
        return () => {
            setConnectorScaleActive(inputEl, false);
            setConnectorScaleActive(outputEl, false);
        };
    }, [node.id, showSideConnectors]);
    const setHover = useCallback((on: boolean) => {
        const el = nodeRef.current;
        // 仅在悬停期间订阅实时缩放补偿，其余远景节点零监听、零样式写入。
        setConnectorScaleActive(inputConnectorHitRef.current, on);
        setConnectorScaleActive(outputConnectorHitRef.current, on);
        writeCanvasNodeHoverChrome(el, on);
        setDenseOverviewLabelHover(node.id, on);
    }, [node.id]);
    const startConnectorGesture = useConnectorGesture({
        setHover,
        begin: connectorCallbacks?.onBeginConnectGesture,
        hideDial: onHideConnectionDial,
        startInput: (event) => connectorCallbacks?.onStartConnectFromInput(event),
        startOutput: (event) => connectorCallbacks?.onStartConnectFromOutput(event),
    });
    const keepHover = useCallback(() => {}, []);
    const inputMagnet = useConnectorMagnet<HTMLButtonElement>(getLatestCanvasView().zoom, keepHover, HANDLE_PROXIMITY.left);
    const outputMagnet = useConnectorMagnet<HTMLButtonElement>(getLatestCanvasView().zoom, keepHover, HANDLE_PROXIMITY.right);

    useLayoutEffect(() => {
        if (!labelText) {
            removeDenseOverviewLabel(node.id);
            return;
        }
        upsertDenseOverviewLabel({
            id: node.id,
            x: node.x,
            y: node.y,
            width: w,
            label: labelText,
            iconKey: labelIconKey,
            isSelected,
            isDark,
        });
    }, [node.id, node.x, node.y, w, labelText, labelIconKey, isSelected, isDark]);

    useLayoutEffect(() => () => removeDenseOverviewLabel(node.id), [node.id]);

    useLayoutEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas || !thumbnailSrc) return;
        // 远景轻壳只出现在 zoom ≤ 0.45，与源图同档 128 即可，再大只是放大模糊图
        const maxEdge = DENSE_MEDIA_MICRO_THUMB_EDGE;
        const ratio = w > 0 && h > 0 ? w / h : 1;
        const canvasWidth = ratio >= 1 ? maxEdge : Math.max(1, Math.round(maxEdge * ratio));
        const canvasHeight = ratio >= 1 ? Math.max(1, Math.round(maxEdge / ratio)) : maxEdge;
        // 仅在尺寸变化时重设宽高，避免浏览器无条件清空并重建位图缓冲区
        if (canvas.width !== canvasWidth) canvas.width = canvasWidth;
        if (canvas.height !== canvasHeight) canvas.height = canvasHeight;
        // 静态缩略图倾向软件绘制，减少密集节点的独立合成层。
        const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
        if (!ctx) return;
        ctx.imageSmoothingEnabled = true;
        // 一次性缩绘（结果随后进缓存），用 high 换取远景可读性，不落在缩放热路径上
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = getDenseOverviewStubBackground(node.type, isDark);
        ctx.fillRect(0, 0, canvasWidth, canvasHeight);

        const cacheKey = canvasThumbSnapshotKey(thumbnailSrc, w, h, node.type, isDark);
        const cached = getCanvasThumbSnapshot(cacheKey);
        if (cached) {
            // 命中：离屏位图直接 blit，省 decode + drawImage
            ctx.drawImage(cached, 0, 0, canvasWidth, canvasHeight);
            rememberDecodedOssVariant(thumbnailSrc);
            return;
        }

        let cancelled = false;
        let cancelLoad: (() => void) | null = null;
        const loadUrl = (urlToLoad: string) => {
            if (cancelled) return;
            cancelLoad = enqueueOverviewImageLoad(urlToLoad, (image) => {
                if (cancelled) return;
                rememberDecodedOssVariant(thumbnailSrc);
                void decodeCoverBitmap(image, canvasWidth, canvasHeight).then((source) => {
                    if (cancelled) return;
                    scheduleThumbPaint(() => {
                        if (cancelled) return;
                        // 先画进离屏缓存（原图只缩绘这一次），可见 canvas 再 blit 同尺寸小图
                        const off = document.createElement('canvas');
                        off.width = canvasWidth;
                        off.height = canvasHeight;
                        const octx = off.getContext('2d', { alpha: false, willReadFrequently: true });
                        if (!octx) return;
                        octx.imageSmoothingEnabled = true;
                        octx.imageSmoothingQuality = 'high';
                        octx.fillStyle = getDenseOverviewStubBackground(node.type, isDark);
                        octx.fillRect(0, 0, canvasWidth, canvasHeight);
                        if (source === image) {
                            drawCoverInto(octx, image, image.naturalWidth, image.naturalHeight, canvasWidth, canvasHeight);
                        } else {
                            octx.drawImage(source, 0, 0, canvasWidth, canvasHeight);
                            (source as ImageBitmap).close?.();
                        }
                        ctx.drawImage(off, 0, 0, canvasWidth, canvasHeight);
                        cacheCanvasThumbSnapshot(cacheKey, off);
                    });
                });
            });
        };

        const memL2Hit = peekOssDiskL2DisplayUrl(thumbnailSrc);
        if (memL2Hit) {
            loadUrl(memL2Hit);
        } else if (
            typeof window !== 'undefined' &&
            ('__TAURI_INTERNALS__' in window || '__TAURI__' in window) &&
            /^https?:\/\//i.test(thumbnailSrc)
        ) {
            // 与完整壳共用 L2 磁盘缓存（批量 lookup + 单次流式落盘去重），避免远景重启重复出网
            void lookupOssDiskL2DisplayUrl(thumbnailSrc).then((diskHit) => {
                if (cancelled) return;
                if (diskHit) {
                    loadUrl(diskHit);
                    return;
                }
                void fetchOssDiskL2DisplayUrl(thumbnailSrc).then((fetchedAsset) => {
                    if (cancelled) return;
                    loadUrl(fetchedAsset || thumbnailSrc);
                });
            });
        } else {
            loadUrl(thumbnailSrc);
        }
        return () => {
            cancelled = true;
            cancelLoad?.();
        };
    }, [thumbnailSrc, w, h, node.type, isDark]);

    // 与完整节点壳一致：组层内只用锚点，归位及异步重渲染时保留最后一帧世界坐标。
    const position = (shouldFreezeBoxSelectDragGroupAnchor(node.id)
        ? getBoxSelectDragGroupAnchor(node.id) : null) ?? getCanvasNodeDragLivePosition(node.id) ?? node;

    return (
        <div
            ref={nodeRef}
            data-node-id={node.id}
            data-compact-results-owner={isExpandedCompactResults ? 'true' : undefined}
            data-node-type={node.type}
            data-dense-overview-stub=""
            data-canvas-generating-media={generating ? 'true' : undefined}
            data-render-quality="low"
            className={`absolute rounded-2xl node-wrapper ${isSelected ? 'node-selected-border' : ''} ${isNodeDragging ? 'node-dragging-self' : ''}`}
            style={{
                transform: `translate(${position.x}px, ${position.y}px)`,
                width: w,
                height: h,
                // 空节点不填灰砖：透明底 + 淡描边，位置和尺寸仍然可辨
                background: isEmptyStub || showGeneratingSurface
                    ? 'transparent'
                    : getDenseOverviewStubBackground(node.type, isDark),
                border: isSelected
                    ? undefined
                    : isEmptyStub && !showGeneratingSurface
                      ? isDark
                        ? '1px dashed rgba(255,255,255,0.14)'
                        : '1px dashed rgba(0,0,0,0.18)'
                      : isDark
                        ? '1px solid rgba(255,255,255,0.06)'
                        : '1px solid rgba(0,0,0,0.18)',
                zIndex: isSelected ? 15 : 10,
                overflow: 'visible',
                pointerEvents: 'auto',
            }}
            onMouseDown={onMouseDown}
            onMouseUp={onMouseUp}
            onMouseEnter={() => {
                setHover(true);
                if (node.type === 'gen-image' || node.type === 'gen-video') {
                    void loadCoreNodesGroup().catch(() => {});
                    preloadGenImageVideoNodeChunks();
                }
            }}
            onMouseLeave={() => setHover(false)}
            onPointerDown={
                node.type === 'gen-image' || node.type === 'gen-video'
                    ? (event) => {
                          void loadCoreNodesGroup().catch(() => {});
                          preloadGenImageVideoNodeChunks();
                          startCompactGenPromptAutoOpenClick(node.id, event);
                      }
                    : undefined
            }
        >
            <div data-dense-overview-media="">
            {isAudioNode ? (
                <AudioStubPreview seedUrl={audioSeedUrl} width={w} isDark={isDark} />
            ) : tableBatchSnapshot ? (
                <TableBatchFan snapshot={tableBatchSnapshot} isDark={isDark} />
            ) : thumbnailSrc && !generating ? (
                <canvas
                    ref={canvasRef}
                    className="absolute inset-0 h-full w-full object-cover pointer-events-none select-none"
                    style={{ imageRendering: 'auto' }}
                    aria-hidden
                />
            ) : null}
            {showGeneratingSurface ? (
                <div className="absolute inset-0 z-[2] overflow-hidden rounded-2xl pointer-events-none" data-dense-overview-generating="">
                    <GenerationNodeOverlay
                        seed={node.id}
                        mediaType="image"
                        isDark={isDark}
                        hasUnderlyingContent={false}
                    />
                </div>
            ) : null}
            </div>
            {showSideConnectors && (['input', 'output'] as const).map(direction => (
                direction === 'output' && hidesOutputConnector(node.type) ? null : (
                    <button
                        key={direction}
                        ref={direction === 'input' ? inputConnectorHitRef : outputConnectorHitRef}
                        type="button"
                        tabIndex={-1}
                        className={`connector qiaodoumayi-node-handle node-${direction}-connector-hit dense-overview-connector`}
                        aria-label={direction === 'input' ? tUi('从左侧拖拽连接上游节点') : tUi('从右侧拖拽连接下游节点')}
                        style={{ color: isDark ? '#a1a1aa' : '#71717a' }}
                        onPointerDown={event => startConnectorGesture(event, direction)}
                        onClick={event => event.stopPropagation()}
                        onMouseEnter={direction === 'input' ? inputMagnet.onMouseEnter : outputMagnet.onMouseEnter}
                        onMouseMove={direction === 'input' ? inputMagnet.onMouseMove : outputMagnet.onMouseMove}
                        onMouseLeave={direction === 'input' ? inputMagnet.onMouseLeave : outputMagnet.onMouseLeave}
                    >
                        <div className="dense-overview-connector-plus" aria-hidden
                            ref={direction === 'input' ? inputMagnet.elementRef : outputMagnet.elementRef}>+</div>
                    </button>
                )
            ))}
        </div>
    );
}

function areEqual(prev: DenseOverviewNodeStubProps, next: DenseOverviewNodeStubProps): boolean {
    return (
        prev.isDark === next.isDark &&
        prev.isSelected === next.isSelected &&
        prev.hideHeaderLabel === next.hideHeaderLabel &&
        prev.onMouseDown === next.onMouseDown &&
        prev.onMouseUp === next.onMouseUp &&
        prev.connectorCallbacks === next.connectorCallbacks &&
        prev.onHideConnectionDial === next.onHideConnectionDial &&
        prev.isNodeDragging === next.isNodeDragging &&
        prev.node.id === next.node.id &&
        prev.node.type === next.node.type &&
        prev.node.x === next.node.x &&
        prev.node.y === next.node.y &&
        prev.node.width === next.node.width &&
        prev.node.height === next.node.height
        && prev.node.nodeName === next.node.nodeName
        && prev.node.prompt === next.node.prompt
        && prev.node.content === next.node.content
        && prev.node.thumbnailUrl === next.node.thumbnailUrl
        && prev.node.isGenerating === next.node.isGenerating
        && prev.node.settings === next.node.settings
    );
}

export const DenseOverviewNodeStub = memo(DenseOverviewNodeStubComponent, areEqual);
