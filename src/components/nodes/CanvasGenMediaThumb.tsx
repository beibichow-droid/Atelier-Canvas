import React, { memo, useCallback, useEffect, useRef, useState } from 'react';
import type { CanvasNode } from '../../types';
import { useCanvasNodeThumbSrc } from '../../hooks/useCanvasNodeThumbSrc';
import { CanvasMediaThumbShell } from './CanvasMediaThumbShell';
import {
    parsePreviewSizeLabel,
    shouldShowGenNodeFailureBanner,
} from './genImageVideo/utils/compactPreviewUtils';
import { applyCanvasNodeCompactMediaFitLive } from '../../utils/canvasNodeMediaFitLive';
import { GenNodeFailureOverlay } from './genImageVideo/GenNodeFailureOverlay';
import {
    getGenNodeOssDisplayUrl,
    isGlobalOssUploadEnabled,
    isLikelyVideoDisplayUrl,
    OSS_REMOTE_URL_SETTING_KEY,
    probeHttpImageDimensions,
    scheduleBrokenOssVideoPosterHeal,
    scheduleOssGenImageThumbHealIfNeeded,
    scheduleOssVideoPosterHealIfNeeded,
} from '../../utils/globalOssMaterial';
import { isCanvasLocalCacheMode } from '../../utils/canvasStorageMode';
import { calcInputImageNodeDisplaySize, isCanvasMediaDisplayFrameSettled } from '../../utils/imageOptimizer';
import { getVideoMetadata } from '../../utils/image';
import { getVideoDisplayUrl } from '../../utils/helpers';
import { subscribeCanvasMediaProbeWindow } from '../../utils/canvasHoverPlayback';
import { useCanvasHoverPlayback } from '../../app/canvasNodes/useCanvasHoverPlayback';
import { CanvasHoverVideo } from './CanvasHoverVideo';
import { startCompactGenPromptAutoOpenClick } from '../../utils/compactGenPromptAutoOpen';
import {
    GEN_PREVIEW_HOVER_CHROME_ENTER,
    GEN_PREVIEW_HOVER_CHROME_LEAVE,
} from '../../utils/canvasNodeHoverChrome';
import { preloadGenImageVideoNodeChunks } from './genImageVideo/GenImageVideoNodeRouter';
import { useCanvasNodePointerHover } from '../../app/canvasNodes/useCanvasNodePointerHover';
import { GenerationNodeOverlay } from '../UI/GenerationNodeOverlay';
import { isNodeGeneratingVisualActive } from '../../utils/canvasNodeGeneratingVisual';
import { useNodeRuntimeGenerating } from '../../stores/taskRuntimeStore';

/** 回图自动包边探测的全局并发上限：同一批回图落地时避免 N 个节点并发读视频 metadata / HTTP 尺寸，把空闲 FPS 打穿 */
const FIT_PROBE_CONCURRENCY = 3;
let activeFitProbes = 0;
const fitProbeQueue: Array<() => void> = [];

function acquireFitProbeSlot(isCancelled: () => boolean): Promise<() => void> {
    return new Promise((resolve, reject) => {
        const tryAcquire = () => {
            if (isCancelled()) {
                reject(new DOMException('Aborted', 'AbortError'));
                return;
            }
            if (activeFitProbes >= FIT_PROBE_CONCURRENCY) {
                fitProbeQueue.push(tryAcquire);
                return;
            }
            activeFitProbes += 1;
            let released = false;
            resolve(() => {
                if (released) return;
                released = true;
                activeFitProbes -= 1;
                const next = fitProbeQueue.shift();
                if (next) next();
            });
        };
        tryAcquire();
    });
}

export interface CanvasGenMediaThumbProps {
    node: CanvasNode;
    isDark: boolean;
    setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    /** Ctrl+框选多选轻壳：跳过包边探测，避免批量 setNodes 卡帧 */
    boxSelectLightShell?: boolean;
    /** 紧凑完整壳已负责封面、缩略图与尺寸同步；底图跳过这些重复任务。 */
    backgroundOnly?: boolean;
    enableGenerationNodeAnimation?: boolean;
    loadingOverlayActive?: boolean;
    onRevealStart?: () => void;
    /** 完整壳已挂播放器时关掉轻壳悬停解码，避免选中后再叠一层视频 */
    enableHoverPlayback?: boolean;
}

function areCanvasGenMediaThumbEqual(
    prev: CanvasGenMediaThumbProps,
    next: CanvasGenMediaThumbProps,
): boolean {
    if (prev.isDark !== next.isDark) return false;
    if (prev.boxSelectLightShell !== next.boxSelectLightShell) return false;
    if (prev.backgroundOnly !== next.backgroundOnly) return false;
    if (prev.node.id !== next.node.id || prev.node.type !== next.node.type) return false;
    if (prev.node.width !== next.node.width || prev.node.height !== next.node.height) return false;
    if (prev.node.content !== next.node.content) return false;
    if (
        (prev.node as { videoPosterUrl?: string }).videoPosterUrl !==
        (next.node as { videoPosterUrl?: string }).videoPosterUrl
    ) {
        return false;
    }
    if (prev.node.isGenerating !== next.node.isGenerating) return false;
    if (prev.node.errorMsg !== next.node.errorMsg) return false;
    if (prev.node.settings !== next.node.settings) return false;
    if (prev.setNodes !== next.setNodes) return false;
    if (prev.enableGenerationNodeAnimation !== next.enableGenerationNodeAnimation) return false;
    if (prev.loadingOverlayActive !== next.loadingOverlayActive) return false;
    if (prev.enableHoverPlayback !== next.enableHoverPlayback) return false;
    return true;
}

/** 绘画 / 视频节点 — 远景/屏外轻量壳；保留上一帧缩略图避免切换瞬间空白 */
function CanvasGenMediaThumbComponent({
    node,
    isDark,
    setNodes,
    boxSelectLightShell = false,
    backgroundOnly = false,
    enableGenerationNodeAnimation,
    loadingOverlayActive,
    onRevealStart,
    enableHoverPlayback = true,
}: CanvasGenMediaThumbProps) {
    const runtimeGenerating = useNodeRuntimeGenerating(node.id);
    const generating =
        runtimeGenerating ||
        node.isGenerating === true ||
        isNodeGeneratingVisualActive(node.id);
    const { src: resolved, preferEager, onMediaLoad, onMediaError } = useCanvasNodeThumbSrc(node);
    const lastSrcRef = useRef('');
    if (resolved.trim()) {
        lastSrcRef.current = resolved;
    }
    const src = resolved.trim() || lastSrcRef.current;
    const videoPosterSizeRef = useRef<{ src: string; w: number; h: number } | null>(null);
    const [hoverVideoSrc, setHoverVideoSrc] = useState('');
    const hoverResolveSeqRef = useRef(0);
    const isHoverPlayableVideoNode =
        enableHoverPlayback &&
        !boxSelectLightShell &&
        (node.type === 'gen-video' ||
            (node.type === 'topaz-upscale' &&
                (node.settings as { superResMode?: string } | undefined)?.superResMode === 'video'));
    const pointerOnNode = useCanvasNodePointerHover(node.id, isHoverPlayableVideoNode);
    const { mounted: showHoverVideo, playing: hoverVideoPlaying } = useCanvasHoverPlayback(
        node.id,
        Boolean(pointerOnNode && isHoverPlayableVideoNode),
    );

    // 轻壳无有效图片封面时：后台补抽帧 / 从历史同步（OSS gen-video / input-image 视频）
    // 注意：旧逻辑在 src 为 mp4 时也算「有图」而跳过 heal，导致永久占位
    useEffect(() => {
        if (!setNodes || boxSelectLightShell || backgroundOnly) return;
        if (generating) return;
        const hasImagePoster =
            Boolean(src.trim()) &&
            (/\.(jpe?g|png|webp|gif|bmp)(\?|#|$)/i.test(src) ||
                /\/thumbnails\//i.test(src) ||
                src.startsWith('data:image') ||
                src.startsWith('blob:'));
        if (hasImagePoster) return;
        scheduleOssVideoPosterHealIfNeeded(node, setNodes);
    }, [node, setNodes, src, boxSelectLightShell, backgroundOnly, generating]);

    // OSS 绘画节点缺真实 thumbnails/：后台补传并挂轻壳
    useEffect(() => {
        if (!setNodes || boxSelectLightShell || backgroundOnly) return;
        if (node.type !== 'gen-image' || generating) return;
        scheduleOssGenImageThumbHealIfNeeded(node, setNodes);
    }, [node, setNodes, boxSelectLightShell, backgroundOnly, generating]);

    useEffect(() => {
        if (!setNodes || boxSelectLightShell || backgroundOnly) return;
        if (generating) return;
        const settings = (node.settings || {}) as Record<string, unknown>;
        if (settings.hasCustomSize === true) return;

        const applyFit = (mw: number, mh: number) => {
            applyCanvasNodeCompactMediaFitLive({
                nodeId: node.id,
                mw,
                mh,
                setNodes,
                currentWidth: node.width,
                currentHeight: node.height,
                hasCustomSize: false,
            });
        };

        const posterSize = node.type === 'gen-video' && videoPosterSizeRef.current?.src === src
            ? videoPosterSizeRef.current
            : null;
        const parsed =
            posterSize ?? parsePreviewSizeLabel(settings.previewActualSize) ??
            parsePreviewSizeLabel(settings.previewSize) ??
            parsePreviewSizeLabel(settings.imageSize);
        if (parsed) {
            // 已有分辨率文案且外框已贴合：禁止再走 setNodes（松手后多轻壳同时 commit 是掉帧主因之一）
            const fitted = calcInputImageNodeDisplaySize(parsed.w, parsed.h);
            const w = node.width ?? 0;
            const h = node.height ?? 0;
            if (isCanvasMediaDisplayFrameSettled(w, h, fitted.width, fitted.height, parsed.w, parsed.h)) {
                return;
            }
            applyFit(parsed.w, parsed.h);
            return;
        }

        const displaySrc = src.trim() || String(node.content || '').trim();
        if (!displaySrc) return;

        let cancelled = false;
        let started = false;

        const runProbe = () => {
            if (started) return;
            started = true;
            if (cancelled) return;
            const isTopazVideo =
                node.type === 'topaz-upscale' &&
                ((node.settings as { superResMode?: string } | undefined)?.superResMode === 'video' ||
                    isLikelyVideoDisplayUrl(displaySrc));
            if (node.type === 'gen-video' || isTopazVideo) {
                void (async () => {
                    const generated = Array.isArray(settings.generatedImages) ? settings.generatedImages[0] as { fullUrl?: string; url?: string } | undefined : undefined;
                    const playbackSrc = [settings._localVideoPlaybackUrl, settings._ossRemoteUrl, generated?.fullUrl, generated?.url, node.content, displaySrc]
                        .find((value): value is string => typeof value === 'string' && isLikelyVideoDisplayUrl(value));
                    if (!playbackSrc) return;
                    const videoUrl = getVideoDisplayUrl(playbackSrc) || playbackSrc;
                    let releaseFitSlot: () => void = () => {};
                    try {
                        releaseFitSlot = await acquireFitProbeSlot(() => cancelled);
                        const meta = await getVideoMetadata(videoUrl);
                        if (
                            cancelled ||
                            !meta.w ||
                            !meta.h ||
                            meta.w <= 0 ||
                            meta.h <= 0
                        ) {
                            return;
                        }
                        applyFit(meta.w, meta.h);
                    } catch {
                        /* ignore */
                    } finally {
                        releaseFitSlot();
                    }
                })();
                return;
            }

            // 轻壳禁止探测 images/ 原图：全局 OSS 下松手后多节点并发解码原图会把空闲 FPS 打穿。
            // 只用当前展示缩略图（thumbnails/）或已有 OSS display URL 读 naturalWidth。
            void (async () => {
                const thumbHint =
                    (isGlobalOssUploadEnabled() ? getGenNodeOssDisplayUrl(node) : null) ||
                    displaySrc;
                const thumbUrl = String(thumbHint || '').trim();
                if (!thumbUrl || !/^https?:\/\//i.test(thumbUrl)) return;
                let releaseFitSlot: () => void = () => {};
                try {
                    releaseFitSlot = await acquireFitProbeSlot(() => cancelled);
                    const dimensions = await probeHttpImageDimensions(thumbUrl);
                    if (cancelled || !dimensions || dimensions.width <= 0 || dimensions.height <= 0) {
                        return;
                    }
                    applyFit(dimensions.width, dimensions.height);
                } catch {
                    /* ignore */
                } finally {
                    releaseFitSlot();
                }
            })();
        };

        // 拖动中、以及悬停视频仍占着解码槽时不测尺寸。尺寸文案已在上面提前返回。
        const unsubProbeWindow = subscribeCanvasMediaProbeWindow(() => {
            if (!cancelled) runProbe();
        });

        return () => {
            cancelled = true;
            unsubProbeWindow();
        };
    }, [
        node.id,
        node.type,
        node.content,
        generating,
        node.width,
        node.height,
        (node.settings as { hasCustomSize?: boolean; previewActualSize?: unknown; previewSize?: unknown; imageSize?: unknown; superResMode?: string } | undefined)?.hasCustomSize,
        (node.settings as { previewActualSize?: unknown } | undefined)?.previewActualSize,
        (node.settings as { previewSize?: unknown } | undefined)?.previewSize,
        (node.settings as { imageSize?: unknown } | undefined)?.imageSize,
        (node.settings as { superResMode?: string } | undefined)?.superResMode,
        setNodes,
        src,
        boxSelectLightShell,
        backgroundOnly,
    ]);

    const compactImageWidget = (node.settings as Record<string, unknown>)?.compactImageWidget;
    const usePreviewHoverChromeDispatch =
        (node.type === 'gen-image' || node.type === 'gen-video') && compactImageWidget !== false;

    /** 【点击闪修复】悬停即预取完整节点 chunk：选中时 lazy import 不再阻塞主线程，避免 Suspense 占位闪 */
    const preheatedChunkRef = useRef(false);
    const preheatFullNodeChunks = useCallback(() => {
        if (preheatedChunkRef.current) return;
        preheatedChunkRef.current = true;
        preloadGenImageVideoNodeChunks();
    }, []);

    const getGenNodeWrapperEl = useCallback(() => {
        const safeId = typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(node.id) : node.id;
        return document.querySelector(`[data-node-id="${safeId}"].node-wrapper`);
    }, [node.id]);

    const dispatchGenPreviewHoverChrome = useCallback(
        (kind: 'enter' | 'leave', relatedTarget?: EventTarget | null) => {
            const wrapper = getGenNodeWrapperEl();
            if (!wrapper) return;
            wrapper.dispatchEvent(
                new CustomEvent(
                    kind === 'enter' ? GEN_PREVIEW_HOVER_CHROME_ENTER : GEN_PREVIEW_HOVER_CHROME_LEAVE,
                    { detail: { relatedTarget } },
                ),
            );
        },
        [getGenNodeWrapperEl],
    );

    const handlePreviewHoverEnter = useCallback(() => {
        if (usePreviewHoverChromeDispatch) {
            dispatchGenPreviewHoverChrome('enter');
        }
        preheatFullNodeChunks();
    }, [dispatchGenPreviewHoverChrome, usePreviewHoverChromeDispatch, preheatFullNodeChunks]);

    const handlePreviewHoverLeave = useCallback(
        (e: React.MouseEvent) => {
            if (usePreviewHoverChromeDispatch) {
                dispatchGenPreviewHoverChrome('leave', e.relatedTarget);
            }
        },
        [dispatchGenPreviewHoverChrome, usePreviewHoverChromeDispatch],
    );

    useEffect(() => {
        if (!showHoverVideo) {
            hoverResolveSeqRef.current += 1;
            setHoverVideoSrc('');
            return undefined;
        }
        const seq = ++hoverResolveSeqRef.current;
        const current = node;
        void (async () => {
            const settings = (current.settings || {}) as Record<string, unknown>;
            const generated = Array.isArray(settings.generatedImages)
                ? (settings.generatedImages as Array<{
                      fullUrl?: string;
                      url?: string;
                      assetId?: string;
                      id?: string;
                  }>)[0]
                : undefined;
            const direct = [
                settings._localVideoPlaybackUrl,
                settings[OSS_REMOTE_URL_SETTING_KEY],
                generated?.fullUrl,
                generated?.url,
                (current as { selectedPreviewVideo?: string }).selectedPreviewVideo,
                current.content,
            ]
                .map((value) => (typeof value === 'string' ? value.trim() : ''))
                .find((value) => value && isLikelyVideoDisplayUrl(value));
            if (direct) {
                if (hoverResolveSeqRef.current === seq) setHoverVideoSrc(direct);
                return;
            }
            if (!isCanvasLocalCacheMode()) return;
            const assetId = [
                generated?.assetId,
                generated?.id,
                settings._contentAssetId,
                settings._localCacheAssetId,
                settings._assetId,
                (current as { _contentAssetId?: string })._contentAssetId,
            ]
                .map((value) => (typeof value === 'string' ? value.trim() : ''))
                .find(Boolean);
            if (!assetId) return;
            try {
                const { localCacheManager } = await import('../../hooks/useCacheDirectory');
                await localCacheManager.ensureRestored();
                const playback = await localCacheManager.getConvertFileSrcForAsset(assetId);
                if (
                    hoverResolveSeqRef.current === seq &&
                    playback &&
                    isLikelyVideoDisplayUrl(playback)
                ) {
                    setHoverVideoSrc(playback);
                }
            } catch {
                /* 封面继续显示 */
            }
        })();
        return undefined;
    }, [showHoverVideo, node]);

    useEffect(() => {
        if (!isHoverPlayableVideoNode) return;
        if (pointerOnNode) handlePreviewHoverEnter();
        else handlePreviewHoverLeave({ relatedTarget: null } as React.MouseEvent);
    }, [
        pointerOnNode,
        isHoverPlayableVideoNode,
        handlePreviewHoverEnter,
        handlePreviewHoverLeave,
    ]);

    useEffect(() => {
        if (!usePreviewHoverChromeDispatch) return;
        return () => {
            dispatchGenPreviewHoverChrome('leave', null);
        };
    }, [dispatchGenPreviewHoverChrome, usePreviewHoverChromeDispatch, node.id]);

    const { show: showGenNodeErrorBanner, message: compactGenErrorDisplay } =
        shouldShowGenNodeFailureBanner(node);
    const showGeneratingOverlay =
        node.type !== 'gen-image' &&
        node.type !== 'gen-video' &&
        (node.isGenerating === true ||
            (node.settings as Record<string, unknown> | undefined)?.isGenerating === true ||
            isNodeGeneratingVisualActive(node.id));

    return (
        <div
            className="relative h-full w-full"
            data-node-hover-chrome-body={usePreviewHoverChromeDispatch ? true : undefined}
            onMouseEnter={handlePreviewHoverEnter}
            onMouseLeave={handlePreviewHoverLeave}
            onPointerEnter={preheatFullNodeChunks}
            onPointerDownCapture={(event) => {
                preheatFullNodeChunks();
                startCompactGenPromptAutoOpenClick(node.id, event);
            }}
        >
            <CanvasMediaThumbShell
                src={src}
                isDark={isDark}
                nodeType={node.type}
                nodeId={node.id}
                worldWidth={node.width}
                worldHeight={node.height}
                mediaType={
                    node.type === 'topaz-upscale' &&
                    (node.settings as { superResMode?: string } | undefined)?.superResMode === 'video'
                        ? 'video'
                        : undefined
                }
                preferEager={preferEager}
                generating={generating}
                loadingOverlayActive={loadingOverlayActive ?? generating}
                onRevealStart={onRevealStart}
                onMediaLoad={(image) => {
                    onMediaLoad();
                    if (node.type !== 'gen-video' || !resolved.trim() || src !== resolved.trim() ||
                        !image.naturalWidth || !image.naturalHeight) return;
                    videoPosterSizeRef.current = { src, w: image.naturalWidth, h: image.naturalHeight };
                    if (!setNodes || boxSelectLightShell || backgroundOnly || generating) return;
                    applyCanvasNodeCompactMediaFitLive({
                        nodeId: node.id,
                        mw: image.naturalWidth,
                        mh: image.naturalHeight,
                        setNodes,
                        currentWidth: node.width,
                        currentHeight: node.height,
                        hasCustomSize: (node.settings as Record<string, unknown> | undefined)?.hasCustomSize === true,
                    });
                }}
                onMediaError={(failedSrc) => {
                    onMediaError();
                    if (
                        setNodes &&
                        !boxSelectLightShell &&
                        !backgroundOnly &&
                        !generating &&
                        node.type === 'gen-video' &&
                        !isCanvasLocalCacheMode() &&
                        failedSrc &&
                        /^https?:\/\//i.test(failedSrc)
                    ) {
                        scheduleBrokenOssVideoPosterHeal(node, failedSrc, setNodes);
                    }
                }}
            />
            {showHoverVideo && hoverVideoSrc ? (
                <CanvasHoverVideo
                    playing={hoverVideoPlaying}
                    src={getVideoDisplayUrl(hoverVideoSrc) || hoverVideoSrc}
                    poster={src || undefined}
                />
            ) : null}
            {showGeneratingOverlay ? (
                <div
                    className="absolute inset-0 z-[60] overflow-hidden rounded-2xl pointer-events-none"
                    data-compact-gen-preview
                    aria-hidden
                >
                    <div data-compact-gen-progress-layer className="absolute inset-0">
                        <GenerationNodeOverlay
                            seed={node.id}
                            src={resolved.trim() || undefined}
                            mediaType={node.type === 'gen-video' ? 'video' : 'image'}
                            className={resolved.trim() ? 'qiaodoumayi-generation-overlay--poster' : ''}
                            isDark={isDark}
                            hasUnderlyingContent={Boolean(src.trim())}
                            prompt={
                                String((node.settings as { prompt?: unknown } | undefined)?.prompt || '').trim() ||
                                String(node.prompt || '')
                            }
                        />
                    </div>
                </div>
            ) : null}
            {showGenNodeErrorBanner && (
                <GenNodeFailureOverlay
                    message={compactGenErrorDisplay}
                    variant={src.trim() ? 'strip' : 'overlay'}
                />
            )}
        </div>
    );
}

export const CanvasGenMediaThumb = memo(CanvasGenMediaThumbComponent, areCanvasGenMediaThumbEqual);
