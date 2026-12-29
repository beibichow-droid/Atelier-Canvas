import React, { forwardRef, memo, useCallback, useEffect, useState } from 'react';
import { ImageOff, Palette, RotateCcw, Video } from 'lucide-react';
import { SimpleVideoPlayer } from '../../UI/SimpleVideoPlayer';
import { getViewportMediaShellClass } from '../../../utils/viewportMediaShell';
import { getVideoDisplayUrl } from '../../../utils/helpers';
import { getCanvasImageLoadingProps } from '../../../utils/canvasImageDecodePriority';
import {
    forgetRememberedCanvasNodeMediaSrc,
    rememberCanvasNodeMediaSrc,
} from '../../../utils/canvasNodeMediaMemory';
import {
    handleOssThumbLodMediaError,
    isDecodedOssVariantReady,
    useOssCanvasThumbLodUrl,
} from '../../../utils/useOssCanvasThumbLodUrl';
import { stripOssImageProcessParams } from '../../../utils/ossThumbLodUrl';
import { hasOssServerThumbProcess, isLikelyVideoDisplayUrl } from '../../../utils/globalOssMaterial';
import { useDenseMediaColorProxy, useDenseMediaMicroThumb } from '../../../utils/useDenseMediaColorProxy';
import { useDecodedDisplaySrc, isHeavyDataUrl } from '../../../utils/displayImageDecode';
import { isCanvasLocalCacheMode } from '../../../utils/canvasStorageMode';
import { useH3MaxDirectorSession } from '../../../hooks/useH3MaxDirectorSession';
import { markCanvasNodeFullShellPainted } from '../CanvasLightShellBridge';
import { runAfterCanvasImageDecoded, useCanvasMediaReveal } from '../../../utils/canvasMediaReveal';
import { useCanvasHoverPlayback } from '../../../app/canvasNodes/useCanvasHoverPlayback';
import { useCanvasSelectedPlayback } from '../../../app/canvasNodes/useCanvasSelectedPlayback';
import { useCanvasNodePointerHover } from '../../../app/canvasNodes/useCanvasNodePointerHover';
import { CanvasLazyImage } from '../CanvasLazyImage';
import { RelightLivePreview } from '../../UI/lightControl/RelightLivePreview';
import { relightPreviewMatchesOriginal } from '../../UI/lightControl/relightLiveParams';
import type { LightingSettings } from '../../UI/lightControl/types';
import { isNodeGeneratingVisualActive } from '../../../utils/canvasNodeGeneratingVisual';
import { useNodeRuntimeGenerating } from '../../../stores/taskRuntimeStore';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


export interface GenCompactPreviewMediaProps {
    nodeId: string;
    nodeWorldWidth?: number;
    nodeWorldHeight?: number;
    isDark: boolean;
    isVideoNode: boolean;
    /** 未选中且未打开提示词时：仅挂 poster 图，不挂 <video>（轻壳） */
    isNodeSelected?: boolean;
    /** 分享预览沙盒节点：即使本地缓存模式开启，也按公开 HTTPS 视频正常加载与显示控制条 */
    isSharedPreviewNode?: boolean;
    showOssThumbViewportShell: boolean;
    mountOssThumbOnCanvas: boolean;
    compactGenImgSrc?: string;
    /** 选中单节点高清增强用的 OSS 原图 URL（未选中不会加载）。 */
    compactGenOriginalOssUrl?: string;
    compactGenVideoPlaybackSrc?: string;
    compactGenImgLazyLoading: boolean;
    compactVideoBlobUrl: string | null;
    compactGenVideoPosterSrc?: string;
    compactVideoIntrinsic?: { w: number; h: number } | null;
    compactVideoFrameReady: boolean;
    compactWidgetPromptOpen: boolean;
    compactSingleImagePreviewFailed: boolean;
    compactSingleImageDims?: { w: number; h: number } | null;
    showGenNodeErrorBanner: boolean;
    showCompactCenterStartCta: boolean;
    onCompactVideoLoadedMetadata: (e: React.SyntheticEvent<HTMLVideoElement>) => void;
    onCompactVideoLoadedData: () => void;
    onCompactVideoCanPlay: (e: React.SyntheticEvent<HTMLVideoElement>) => void;
    onCompactVideoPlaybackError?: () => void;
    onCompactSingleImageError: () => void;
    onCompactImageIntrinsicSize?: (width: number, height: number) => void;
    onRetryImagePreview?: () => void;
    onStartGenerate: () => void;
    /** 重打光面板打开时，在这张预览图上本地重绘光照 */
    relightImageUrl?: string;
    relightSettings?: LightingSettings;
    relightRevision?: string;
}

function dimsEqual(
    a?: { w: number; h: number } | null,
    b?: { w: number; h: number } | null,
): boolean {
    if (a === b) return true;
    if (!a || !b) return !a && !b;
    return a.w === b.w && a.h === b.h;
}

function H3MaxDirectorLiveVideo({ stream }: { stream: MediaStream }) {
    useUiLanguage();
    const videoRef = React.useRef<HTMLVideoElement | null>(null);
    useEffect(() => {
        const el = videoRef.current;
        if (!el) return;
        el.srcObject = stream;
        el.muted = false;
        void el.play().catch(() => {
            el.muted = true;
            void el.play().catch(() => undefined);
        });
        return () => {
            el.srcObject = null;
        };
    }, [stream]);
    return (
        <video
            ref={videoRef}
            className="h-full w-full object-contain bg-black"
            autoPlay
            playsInline
        />
    );
}

function areGenCompactPreviewMediaEqual(
    prev: GenCompactPreviewMediaProps,
    next: GenCompactPreviewMediaProps,
): boolean {
    return (
        prev.isDark === next.isDark &&
        prev.nodeId === next.nodeId &&
        prev.nodeWorldWidth === next.nodeWorldWidth &&
        prev.nodeWorldHeight === next.nodeWorldHeight &&
        prev.isVideoNode === next.isVideoNode &&
        prev.isNodeSelected === next.isNodeSelected &&
        prev.isSharedPreviewNode === next.isSharedPreviewNode &&
        prev.showOssThumbViewportShell === next.showOssThumbViewportShell &&
        prev.mountOssThumbOnCanvas === next.mountOssThumbOnCanvas &&
        prev.compactGenImgSrc === next.compactGenImgSrc &&
        prev.compactGenOriginalOssUrl === next.compactGenOriginalOssUrl &&
        prev.compactGenVideoPlaybackSrc === next.compactGenVideoPlaybackSrc &&
        prev.compactGenImgLazyLoading === next.compactGenImgLazyLoading &&
        prev.compactVideoBlobUrl === next.compactVideoBlobUrl &&
        prev.compactGenVideoPosterSrc === next.compactGenVideoPosterSrc &&
        dimsEqual(prev.compactVideoIntrinsic, next.compactVideoIntrinsic) &&
        prev.compactVideoFrameReady === next.compactVideoFrameReady &&
        prev.compactWidgetPromptOpen === next.compactWidgetPromptOpen &&
        prev.compactSingleImagePreviewFailed === next.compactSingleImagePreviewFailed &&
        dimsEqual(prev.compactSingleImageDims, next.compactSingleImageDims) &&
        prev.showGenNodeErrorBanner === next.showGenNodeErrorBanner &&
        prev.showCompactCenterStartCta === next.showCompactCenterStartCta &&
        prev.onRetryImagePreview === next.onRetryImagePreview &&
        prev.relightImageUrl === next.relightImageUrl &&
        prev.relightRevision === next.relightRevision
    );
}

const GenCompactPreviewMediaComponent = forwardRef<HTMLDivElement, GenCompactPreviewMediaProps>(
    function GenCompactPreviewMedia(
        {
            nodeId,
            nodeWorldWidth,
            nodeWorldHeight,
            isDark,
            isVideoNode,
            isNodeSelected = false,
            isSharedPreviewNode = false,
            showOssThumbViewportShell,
            mountOssThumbOnCanvas,
            compactGenImgSrc,
            compactGenOriginalOssUrl,
            compactGenVideoPlaybackSrc,
            compactGenImgLazyLoading,
            compactVideoBlobUrl,
            compactGenVideoPosterSrc,
            compactVideoIntrinsic,
            compactVideoFrameReady,
            compactWidgetPromptOpen,
            compactSingleImagePreviewFailed,
            compactSingleImageDims,
            showGenNodeErrorBanner,
            showCompactCenterStartCta,
            onCompactVideoLoadedMetadata,
            onCompactVideoLoadedData,
            onCompactVideoCanPlay,
            onCompactVideoPlaybackError,
            onCompactSingleImageError,
            onCompactImageIntrinsicSize,
            onRetryImagePreview,
            onStartGenerate,
            relightImageUrl,
            relightSettings,
        },
        previewAnchorRef,
    ) {
    useUiLanguage();
        const runtimeGenerating = useNodeRuntimeGenerating(nodeId);
        const generating =
            runtimeGenerating || isNodeGeneratingVisualActive(nodeId);
        const directorSession = useH3MaxDirectorSession(nodeId);
        const directorStream = directorSession?.stream || null;
        const directorActive =
            directorSession?.status === 'live' || directorSession?.status === 'connecting';
        const baseImgSrc =
            typeof compactGenImgSrc === 'string' ? compactGenImgSrc.trim() : '';
        const basePosterSrc =
            typeof compactGenVideoPosterSrc === 'string' ? compactGenVideoPosterSrc.trim() : '';
        const lodDisplaySize = {
            worldWidth: nodeWorldWidth,
            worldHeight: nodeWorldHeight,
            preferCrisp: isNodeSelected,
            originalUrl: !isVideoNode ? compactGenOriginalOssUrl : undefined,
        };
        const lodImgInput = isVideoNode && isLikelyVideoDisplayUrl(baseImgSrc) ? '' : baseImgSrc;
        const lodImgSrc = useOssCanvasThumbLodUrl(lodImgInput, lodDisplaySize);
        const lodPosterSrc = useOssCanvasThumbLodUrl(basePosterSrc, {
            worldWidth: nodeWorldWidth,
            worldHeight: nodeWorldHeight,
            preferCrisp: isNodeSelected,
        });
        const [imgFallback, setImgFallback] = useState<string | null>(null);
        const [posterFallback, setPosterFallback] = useState<string | null>(null);
        useEffect(() => {
            setImgFallback(null);
        }, [lodImgSrc]);
        useEffect(() => {
            setPosterFallback(null);
        }, [lodPosterSrc]);
        // 重 dataURL（大图）：先经 Worker 解码成 ≤1600px 展示图，避免 <img> 主线程解析 base64 + 全尺寸解码
        const heavyDataUrl = isHeavyDataUrl(baseImgSrc);
        const { data: decodedSrc, failed: decodedFailed } = useDecodedDisplaySrc(
            heavyDataUrl ? baseImgSrc : '',
        );
        const displayImgSrc = imgFallback || decodedSrc || lodImgSrc;
        const displayPosterSrc = posterFallback || lodPosterSrc;
        const revealSrc = isVideoNode ? displayPosterSrc || displayImgSrc : displayImgSrc;
        const reveal = useCanvasMediaReveal(revealSrc, generating, nodeId);
        const denseColorProxy = useDenseMediaColorProxy();
        const denseMicroThumb = useDenseMediaMicroThumb();
        /** 默认只挂封面。未选中悬停停顿后再占唯一解码槽；选中节点立即挂播放器。拖动画布时槽位清空，退回海报。 */
        // 封面就绪不等于播放器首帧就绪；只认当前 video 的加载事件。
        const [readyVideo, setReadyVideo] = useState<HTMLVideoElement | null>(null);
        const [videoRetryEpoch, setVideoRetryEpoch] = useState(0);
        const handleVideoPlaybackError = useCallback(() => {
            onCompactVideoPlaybackError?.();
        }, [onCompactVideoPlaybackError]);
        const handleVideoPlaybackRetry = useCallback(() => {
            setVideoRetryEpoch((epoch) => epoch + 1);
            onCompactVideoPlaybackError?.();
        }, [onCompactVideoPlaybackError]);
        const pointerOnNode = useCanvasNodePointerHover(
            nodeId,
            Boolean(isVideoNode && (compactGenVideoPlaybackSrc || compactVideoBlobUrl)),
        );
        const { mounted: hoverVideoMounted, playing: hoverAutoPlaying } = useCanvasHoverPlayback(
            nodeId,
            pointerOnNode && isVideoNode,
        );
        // 选中/提示词打开也走全局 1 槽预算，多选不会无上限挂 preload=metadata
        const selectedPlaybackOwned = useCanvasSelectedPlayback(
            nodeId,
            Boolean(isVideoNode && (isNodeSelected || compactWidgetPromptOpen)),
        );

        const microThumbSrc =
            denseMicroThumb && !isNodeSelected && !compactWidgetPromptOpen
                ? displayPosterSrc || displayImgSrc || ''
                : '';

        /** 既没图也没封面：远景只留描边，不铺实色砖（与 DenseOverviewNodeStub 的空态一致） */
        const hasAnyMediaSrc = Boolean(lodImgSrc || lodPosterSrc);

        // 实时画面来自 MediaStream，不依赖生成结果 URL 或缩略图。
        if (isVideoNode && directorActive) {
            const videoShellClass = getViewportMediaShellClass(isDark);
            return (
                <div
                    ref={previewAnchorRef}
                    className={`absolute inset-0 overflow-hidden rounded-2xl ${videoShellClass}`}
                >
                    {directorStream ? (
                        <H3MaxDirectorLiveVideo stream={directorStream} />
                    ) : (
                        <div className="absolute inset-0 flex items-center justify-center">
                            <div
                                className={
                                    isDark
                                        ? 'h-5 w-5 rounded-full border-2 border-zinc-600 border-t-zinc-300 animate-spin'
                                        : 'h-5 w-5 rounded-full border-2 border-zinc-300 border-t-zinc-500 animate-spin'
                                }
                            />
                        </div>
                    )}
                    <div className="pointer-events-none absolute left-2 top-2 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] text-white">
                        {directorSession?.status === 'connecting'
                            ? tUi("导演连接中")
                            : tUi("导演中 {0}s", Math.max(0, Math.round(directorSession?.playbackSeconds || 0)))}
                    </div>
                </div>
            );
        }

        if (
            !(isVideoNode && hoverVideoMounted) &&
            ((!isNodeSelected &&
                !compactWidgetPromptOpen &&
                showOssThumbViewportShell) ||
            (denseColorProxy && !denseMicroThumb && !isNodeSelected && !compactWidgetPromptOpen))
        ) {
            return (
                <div
                    ref={previewAnchorRef}
                    className={`absolute inset-0 rounded-2xl border pointer-events-none ${
                        hasAnyMediaSrc
                            ? getViewportMediaShellClass(isDark)
                            : isDark
                              ? 'border-dashed border-white/10'
                              : 'border-dashed border-black/15'
                    }`}
                    aria-hidden
                    data-dense-media-color-proxy={denseColorProxy ? '' : undefined}
                />
            );
        }

        if (microThumbSrc && !(isVideoNode && hoverVideoMounted)) {
            return (
                <div
                    ref={previewAnchorRef}
                    className="absolute inset-0 overflow-hidden rounded-2xl pointer-events-none"
                    data-dense-media-micro-thumb=""
                    aria-hidden
                >
                    <img
                        src={microThumbSrc}
                        alt=""
                        {...getCanvasImageLoadingProps(false)}
                        draggable={false}
                        decoding="async"
                        className="absolute inset-0 h-full w-full object-cover"
                        onError={() => {
                            handleOssThumbLodMediaError(
                                microThumbSrc,
                                isVideoNode ? setPosterFallback : setImgFallback,
                                isVideoNode ? basePosterSrc : baseImgSrc,
                            );
                        }}
                        data-oss-thumb-base={
                            stripOssImageProcessParams(
                                isVideoNode ? compactGenVideoPosterSrc || '' : compactGenImgSrc || '',
                            ) || undefined
                        }
                    />
                </div>
            );
        }

        // 选中 / 提示词打开：完整壳必须 DOM 挂图；勿被视口占位闸门挡成 Image 图标
        const hasMedia =
            (isNodeSelected ||
                compactWidgetPromptOpen ||
                mountOssThumbOnCanvas ||
                (isVideoNode && hoverVideoMounted)) &&
            Boolean(compactGenImgSrc || compactGenVideoPlaybackSrc || compactVideoBlobUrl);

        if (!hasMedia) {
            if (showGenNodeErrorBanner) return null;
            if (generating) {
                return (
                    <div
                        ref={previewAnchorRef}
                        className="absolute inset-0 pointer-events-none"
                        data-gen-empty-shell=""
                        aria-hidden
                    />
                );
            }
            return (
                <div
                    ref={previewAnchorRef}
                    className="absolute inset-0 flex flex-col items-center justify-center gap-2 pointer-events-none"
                >
                    {isVideoNode ? (
                        <Video size={44} className={isDark ? 'text-zinc-600' : 'text-zinc-400'} />
                    ) : (
                        <Palette size={44} className={isDark ? 'text-zinc-600' : 'text-zinc-400'} />
                    )}
                    {showCompactCenterStartCta && (
                        <button
                            type="button"
                            className={`pointer-events-auto px-4 py-2 rounded-lg text-sm font-medium border shadow-sm transition-colors ${
                                isDark
                                    ? 'bg-sky-600/90 hover:bg-sky-500 text-white border-sky-400/50'
                                    : 'bg-sky-500 hover:bg-sky-600 text-white border-sky-600/40'
                            }`}
                            onPointerDown={(e) => e.stopPropagation()}
                            onMouseDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                                e.stopPropagation();
                                onStartGenerate();
                            }}
                        >
                            {isVideoNode ? tUi("开始视频") : tUi("开始绘图")}
                        </button>
                    )}
                </div>
            );
        }

        // 大 dataURL 解码中：先显示轻量占位，避免主线程解析 + 解码尖峰；解码失败则回退原图
        if (heavyDataUrl && !decodedSrc && !decodedFailed && !imgFallback) {
            const loadingShellClass = `absolute inset-0 flex items-center justify-center rounded-2xl ${getViewportMediaShellClass(isDark)}`;
            return (
                <div ref={previewAnchorRef} className={loadingShellClass} aria-hidden>
                    <div
                        className={
                            isDark
                                ? 'h-5 w-5 rounded-full border-2 border-zinc-600 border-t-zinc-300 animate-spin'
                                : 'h-5 w-5 rounded-full border-2 border-zinc-300 border-t-zinc-500 animate-spin'
                        }
                    />
                </div>
            );
        }

        if (isVideoNode) {
            const videoShellClass = getViewportMediaShellClass(isDark);
            const posterSrc = displayPosterSrc;
            const localCacheMode = isCanvasLocalCacheMode() && !isSharedPreviewNode;
            // 悬停才起播；选中仅当抢到全局选中解码槽才挂播放器（否则海报）。
            const lightPreview =
                !hoverVideoMounted && !selectedPlaybackOwned;

            if (compactGenImgLazyLoading && !compactGenVideoPlaybackSrc && !posterSrc) {
                return (
                    <div
                        ref={previewAnchorRef}
                        className={`absolute inset-0 rounded-2xl border pointer-events-none flex items-center justify-center ${videoShellClass}`}
                        aria-hidden
                    >
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            width="44"
                            height="44"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.75"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            className={isDark ? 'text-zinc-600' : 'text-zinc-400'}
                        >
                            <path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5" />
                            <rect x="2" y="6" width="14" height="12" rx="2" />
                        </svg>
                    </div>
                );
            }

            const dims = compactVideoIntrinsic;
            const wrapWithAspect = (inner: React.ReactNode) => {
                if (!dims || dims.w <= 0 || dims.h <= 0) {
                    return (
                        <div
                            ref={previewAnchorRef}
                            className="absolute inset-0 min-h-0 min-w-0 overflow-hidden"
                        >
                            {inner}
                        </div>
                    );
                }
                const portrait = dims.h > dims.w;
                return (
                    <div
                        className="absolute inset-0 flex min-h-0 min-w-0 items-center justify-center overflow-hidden"
                    >
                        <div
                            ref={previewAnchorRef}
                            className={
                                portrait
                                    ? 'h-full max-h-full w-auto max-w-full min-h-0 min-w-0 overflow-hidden rounded-2xl pointer-events-none'
                                    : 'h-auto max-h-full w-full max-w-full min-h-0 min-w-0 overflow-hidden rounded-2xl pointer-events-none'
                            }
                            style={{ aspectRatio: `${dims.w} / ${dims.h}` }}
                        >
                            {inner}
                        </div>
                    </div>
                );
            };

            const revealFrame = (media: React.ReactNode) => (
                <div className="canvas-media-reveal-clip relative h-full w-full min-h-0 min-w-0 overflow-hidden" data-canvas-media-clip="">
                    {reveal.underlaySrc ? (
                        <img
                            src={reveal.underlaySrc}
                            alt=""
                            aria-hidden
                            draggable={false}
                            className="canvas-media-reveal-underlay absolute inset-0 h-full w-full object-contain pointer-events-none"
                            style={{ filter: 'blur(14px)', transform: 'scale(1.1)' }}
                        />
                    ) : null}
                    <div
                        className={`canvas-media-reveal-content absolute inset-0 h-full w-full${
                            reveal.generatingShell ? ' is-generating-shell' : ''
                        }${reveal.replacing ? ' is-replacing' : ''}${
                            reveal.phase === 'revealing' ? ' is-revealing' : ''
                        }`}
                        style={reveal.style}
                    >
                        {media}
                    </div>
                </div>
            );

            if (lightPreview && !posterSrc) {
                return wrapWithAspect(
                    <div className={`flex h-full w-full items-center justify-center rounded-2xl border ${videoShellClass}`}>
                        <Video size={44} className={isDark ? 'text-zinc-600' : 'text-zinc-400'} />
                    </div>,
                );
            }

            const videoSrc =
                (compactVideoBlobUrl ??
                    (getVideoDisplayUrl(compactGenVideoPlaybackSrc!) || compactGenVideoPlaybackSrc)) ||
                '';
            const hasVideoFrame = Boolean(
                readyVideo?.isConnected &&
                readyVideo.getAttribute('src') === videoSrc &&
                readyVideo.readyState >= 2,
            );
            const videoEl = revealFrame(
                <div className="relative h-full w-full min-h-0 min-w-0">
                    {posterSrc ? (
                        <CanvasLazyImage
                            src={posterSrc}
                            alt=""
                            draggable={false}
                            className={`h-full w-full object-contain pointer-events-none select-none rounded-2xl ${
                                !lightPreview && hasVideoFrame ? 'opacity-0' : 'opacity-100'
                            }`}
                            {...getCanvasImageLoadingProps(false)}
                            skipDualBuffer={isDecodedOssVariantReady(posterSrc)}
                            onLoad={(image) => {
                                runAfterCanvasImageDecoded(image, () => {
                                    rememberCanvasNodeMediaSrc(nodeId, basePosterSrc);
                                    reveal.markReady(posterSrc);
                                    markCanvasNodeFullShellPainted(nodeId);
                                });
                            }}
                            onError={() => {
                                if (handleOssThumbLodMediaError(posterSrc, setPosterFallback, basePosterSrc)) return;
                                forgetRememberedCanvasNodeMediaSrc(nodeId);
                            }}
                        />
                    ) : null}
                    {/* 播放地址还没解析出来时只留封面。空 src 会立刻触发「视频加载失败」。 */}
                    {!lightPreview && videoSrc ? (
                        <SimpleVideoPlayer
                            canvasHoverPlayback
                        key={`${videoSrc}\0${videoRetryEpoch}`}
                        className={
                            compactVideoFrameReady || posterSrc
                                ? '!bg-transparent'
                                : `${videoShellClass} !bg-[#1f1f1f]/75`
                        }
                        videoClassName="pointer-events-none select-none cursor-default"
                        src={videoSrc}
                        poster={displayPosterSrc || compactGenVideoPosterSrc}
                        defaultMuted={localCacheMode || hoverAutoPlaying}
                        defaultControlsVisible={
                            localCacheMode || hoverAutoPlaying ? false : compactVideoFrameReady
                        }
                        // 悬停预览只预取元数据；实际播放再按需取帧，避免扫过节点时抢画布带宽。
                        preload={hoverAutoPlaying || (!localCacheMode && (isNodeSelected || compactWidgetPromptOpen)) ? 'metadata' : 'none'}
                        autoPlay={hoverAutoPlaying}
                        loop={hoverAutoPlaying}
                        showCenterPlayButton={!hoverAutoPlaying && isNodeSelected}
                        keyboardActive={isNodeSelected && !compactWidgetPromptOpen}
                        selected={isNodeSelected}
                        hovered={pointerOnNode}
                        releaseOnUnmount
                        onLoadedData={(event) => {
                            if (event.currentTarget.readyState >= 2) setReadyVideo(event.currentTarget);
                            reveal.markReady(displayPosterSrc || videoSrc);
                            onCompactVideoLoadedData();
                        }}
                        onLoadedMetadata={onCompactVideoLoadedMetadata}
                        onError={handleVideoPlaybackError}
                        onRetry={handleVideoPlaybackRetry}
                        onCanPlay={(e) => {
                            if (e.currentTarget.readyState >= 2) setReadyVideo(e.currentTarget);
                            reveal.markReady(displayPosterSrc || videoSrc);
                            onCompactVideoCanPlay(e);
                        }}
                        onMouseDown={(e) => {
                            if (e.ctrlKey || e.metaKey) e.stopPropagation();
                        }}
                        onClick={(e) => e.stopPropagation()}
                    />
                    ) : null}
                    {!compactVideoFrameReady &&
                    !posterSrc &&
                    !generating &&
                    !reveal.replacing &&
                    reveal.phase === 'idle' ? (
                        <div
                            className={`absolute inset-0 z-20 rounded-2xl border pointer-events-none ${videoShellClass}`}
                            aria-hidden
                        />
                    ) : null}
                </div>
            );
            return wrapWithAspect(videoEl);
        }

        if (compactSingleImagePreviewFailed) {
            if (showGenNodeErrorBanner) return null;
            if (generating) {
                return (
                    <div
                        ref={previewAnchorRef}
                        className="absolute inset-0 pointer-events-none"
                        data-gen-empty-shell=""
                        aria-hidden
                    />
                );
            }
            return (
                <div
                    ref={previewAnchorRef}
                    className="absolute inset-0 overflow-hidden rounded-2xl pointer-events-none"
                >
                    {reveal.underlaySrc && (
                        <img
                            src={reveal.underlaySrc}
                            alt=""
                            aria-hidden
                            draggable={false}
                            className="absolute inset-0 h-full w-full object-contain"
                        />
                    )}
                    <div className={`absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center ${
                        isDark ? 'bg-[#1f1f1f]/90' : 'bg-white/90'
                    }`}>
                        <ImageOff size={38} className={isDark ? 'text-zinc-500' : 'text-zinc-400'} />
                        <span className={isDark ? 'text-sm text-zinc-200' : 'text-sm text-zinc-700'}>
                            {tUi("图片预览加载失败")}</span>
                        <span className={isDark ? 'text-xs text-zinc-400' : 'text-xs text-zinc-500'}>
                            {tUi("请重试，或从历史结果中选择其他图片")}</span>
                        {onRetryImagePreview && (
                            <button
                                type="button"
                                className={`pointer-events-auto inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs transition-colors ${
                                    isDark
                                        ? 'border-zinc-600 bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                                        : 'border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-100'
                                }`}
                                onPointerDown={(e) => e.stopPropagation()}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onRetryImagePreview();
                                }}
                            >
                                <RotateCcw size={13} />
                                {tUi("重新加载")}</button>
                        )}
                        {showCompactCenterStartCta && (
                            <button
                                type="button"
                                className={`pointer-events-auto px-4 py-2 rounded-lg text-sm font-medium border shadow-sm transition-colors ${
                                    isDark
                                        ? 'bg-sky-600/90 hover:bg-sky-500 text-white border-sky-400/50'
                                        : 'bg-sky-500 hover:bg-sky-600 text-white border-sky-600/40'
                                }`}
                                onPointerDown={(e) => e.stopPropagation()}
                                onMouseDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onStartGenerate();
                                }}
                            >
                                {tUi("开始绘图")}</button>
                        )}
                    </div>
                </div>
            );
        }

        const dims = compactSingleImageDims;
        const imgLoadingProps = getCanvasImageLoadingProps(compactWidgetPromptOpen);
        // images/?process 不可剥参：剥掉会变成裸原图被轻壳记住并复用
        const rememberBase =
            /\/images\//i.test(baseImgSrc) &&
            !/\/thumbnails\//i.test(baseImgSrc) &&
            hasOssServerThumbProcess(baseImgSrc)
                ? baseImgSrc
                : stripOssImageProcessParams(baseImgSrc) || baseImgSrc;
        const imgEl = (
            <div className="canvas-media-reveal-clip relative h-full w-full overflow-hidden" data-canvas-media-clip="">
                {reveal.underlaySrc ? (
                    <img
                        src={reveal.underlaySrc}
                        alt=""
                        aria-hidden
                        draggable={false}
                        className="canvas-media-reveal-underlay absolute inset-0 h-full w-full object-contain object-center pointer-events-none"
                        style={{ filter: 'blur(14px)', transform: 'scale(1.1)' }}
                    />
                ) : null}
                <div
                    className={`canvas-media-reveal-content absolute inset-0 h-full w-full${
                        reveal.generatingShell ? ' is-generating-shell' : ''
                    }${reveal.replacing ? ' is-replacing' : ''}${
                        reveal.phase === 'revealing' ? ' is-revealing' : ''
                    }`}
                    style={reveal.style}
                >
                    <CanvasLazyImage
                        src={displayImgSrc || ''}
                        alt=""
                        className="h-full w-full object-contain object-center select-none pointer-events-none"
                        draggable={false}
                        {...imgLoadingProps}
                        skipDualBuffer={isDecodedOssVariantReady(displayImgSrc)}
                        onLoad={(image) => {
                            rememberCanvasNodeMediaSrc(nodeId, rememberBase);
                            reveal.markReady(displayImgSrc);
                            markCanvasNodeFullShellPainted(nodeId);
                            if (image.naturalWidth > 0 && image.naturalHeight > 0) {
                                onCompactImageIntrinsicSize?.(image.naturalWidth, image.naturalHeight);
                            }
                        }}
                        onError={() => {
                            if (handleOssThumbLodMediaError(displayImgSrc, setImgFallback, baseImgSrc)) return;
                            forgetRememberedCanvasNodeMediaSrc(nodeId, rememberBase);
                            onCompactSingleImageError();
                        }}
                    />
                    {relightImageUrl && relightSettings && !relightPreviewMatchesOriginal(relightSettings) && (displayImgSrc || relightImageUrl) ? (
                        <RelightLivePreview
                            imageUrl={displayImgSrc || relightImageUrl}
                            settings={relightSettings}
                            objectFit="contain"
                        />
                    ) : null}
                </div>
            </div>
        );

        if (!dims || dims.w <= 0 || dims.h <= 0) {
            return (
                <div
                    ref={previewAnchorRef}
                    className="absolute inset-0 overflow-hidden rounded-2xl"
                    data-canvas-media-clip=""
                >
                    {imgEl}
                </div>
            );
        }

        const portrait = dims.h > dims.w;
        return (
            <div className="flex h-full w-full min-w-0 items-center justify-center overflow-hidden">
                <div
                    ref={previewAnchorRef}
                    data-canvas-media-clip=""
                    className={
                        portrait
                            ? 'h-full max-h-full w-auto max-w-full min-h-0 min-w-0 overflow-hidden rounded-2xl'
                            : 'h-auto max-h-full w-full max-w-full min-h-0 min-w-0 overflow-hidden rounded-2xl'
                    }
                    style={{ aspectRatio: `${dims.w} / ${dims.h}` }}
                >
                    {imgEl}
                </div>
            </div>
        );
    },
);

export const GenCompactPreviewMedia = memo(GenCompactPreviewMediaComponent, areGenCompactPreviewMediaEqual);
