import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { CanvasNode } from '../../types';
import {
    InputImageUploadBusyOverlay,
    InputImageUploadingState,
} from './inputImage/InputImageUploadChrome';
import { useCanvasNodeThumbSrc } from '../../hooks/useCanvasNodeThumbSrc';
import { CanvasMediaThumbShell } from './CanvasMediaThumbShell';
import {
    isAuxImageResultInputImageNode,
    isAuxImageResultPending,
    pickAuxGenerationOverlaySrc,
    shouldHideAuxPendingSourcePreview,
} from '../../utils/expandResultPreview';
import { GenerationNodeOverlay } from '../UI/GenerationNodeOverlay';
import { contentStore } from '../../utils/contentStore';
import { parsePreviewSizeLabel } from './genImageVideo/utils/compactPreviewUtils';
import { applyCanvasNodeInputImageFitLive } from '../../utils/canvasNodeMediaFitLive';
import {
    getInputImageNodeMediaType,
    pickInputImageAudioPlayUrl,
    pickInputImageVideoPlayUrl,
    probeInputImageNodeIntrinsicDimensions,
} from '../../utils/canvasNodeThumbUrl';
import {
    CROP_SPLIT_PENDING_SETTING_KEY,
    isLikelyImageDisplayUrl,
    isLikelyVideoDisplayUrl,
    OSS_UPLOADING_SETTING_KEY,
    scheduleBrokenOssVideoPosterHeal,
    scheduleOssVideoPosterHealIfNeeded,
} from '../../utils/globalOssMaterial';
import { isCanvasLocalCacheMode } from '../../utils/canvasStorageMode';
import { getVideoDisplayUrl } from '../../utils/helpers';
import { subscribeCanvasMediaProbeWindow } from '../../utils/canvasHoverPlayback';
import { useCanvasHoverPlayback } from '../../app/canvasNodes/useCanvasHoverPlayback';
import { useCanvasNodePointerHover } from '../../app/canvasNodes/useCanvasNodePointerHover';
import { CanvasHoverVideo } from './CanvasHoverVideo';
import { AudioStripPlayer } from '../UI/AudioStripPlayer';
import { readShotBreakdownClipWindow } from '../../utils/shotBreakdown';

export interface CanvasInputImageThumbProps {
    node: CanvasNode;
    isDark: boolean;
    setNodes?: React.Dispatch<React.SetStateAction<CanvasNode[]>>;
    /** Ctrl+框选多选轻壳：跳过包边探测，避免批量 setNodes 卡帧 */
    boxSelectLightShell?: boolean;
    loadingOverlayActive?: boolean;
    onRevealStart?: () => void;
    /** 选中后把透明像素铺成这个颜色 */
    matteColor?: string;
    enableHoverPlayback?: boolean;
}

export function CanvasInputImageThumb({
    node,
    isDark,
    setNodes,
    boxSelectLightShell = false,
    loadingOverlayActive,
    onRevealStart,
    matteColor,
    enableHoverPlayback = true,
}: CanvasInputImageThumbProps) {
    const mediaType = getInputImageNodeMediaType(node);
    const isAudioNode = mediaType === 'audio';
    const isVideoNode = mediaType === 'video';
    const thumbSettings = (node.settings as Record<string, unknown> | undefined) || {};
    const alreadyHosted = /^https?:\/\//i.test(String(node.content || '')) || /^https?:\/\//i.test(String(thumbSettings._ossRemoteUrl || ''));
    const isOssUploading = Boolean(thumbSettings[OSS_UPLOADING_SETTING_KEY]) && !alreadyHosted;
    const isCropSplitPending = Boolean(
        (node.settings as Record<string, unknown> | undefined)?.[CROP_SPLIT_PENDING_SETTING_KEY],
    );
    const mediaRevision = Number(
        (node.settings as Record<string, unknown> | undefined)?.mediaRevision,
    ) || 0;
    const { src: resolved, onMediaError, onMediaLoad } = useCanvasNodeThumbSrc(node);
    const lastSrcRef = useRef('');
    const lastMediaRevisionRef = useRef(mediaRevision);
    const [audioPlayUrl, setAudioPlayUrl] = useState(() =>
        isAudioNode ? pickInputImageAudioPlayUrl(node) : '',
    );
    const [hoverVideoSrc, setHoverVideoSrc] = useState('');
    const pointerOnVideo = useCanvasNodePointerHover(node.id, enableHoverPlayback && isVideoNode);
    const hoverResolveSeqRef = useRef(0);
    const { mounted: showHoverVideo, playing: hoverVideoPlaying } = useCanvasHoverPlayback(
        node.id,
        pointerOnVideo && isVideoNode && enableHoverPlayback,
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
            const direct = pickInputImageVideoPlayUrl(current);
            if (direct && isLikelyVideoDisplayUrl(direct)) {
                if (hoverResolveSeqRef.current === seq) setHoverVideoSrc(direct);
                return;
            }
            const content = typeof current.content === 'string' ? current.content.trim() : '';
            if (content && isLikelyVideoDisplayUrl(content)) {
                if (hoverResolveSeqRef.current === seq) setHoverVideoSrc(content);
                return;
            }
            if (!isCanvasLocalCacheMode()) return;
            const settings = (current.settings || {}) as Record<string, unknown>;
            const assetId = [
                settings._localCacheAssetId,
                settings._assetId,
                settings._contentAssetId,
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

    const hoverClip = readShotBreakdownClipWindow(
        (node.settings || {}) as Record<string, unknown>,
    );


    const audioUrlSetting = typeof thumbSettings.audioUrl === 'string' ? thumbSettings.audioUrl : '';
    const audioAssetIdSetting = String(
        thumbSettings._localCacheAssetId ||
            thumbSettings._assetId ||
            (node as { _contentAssetId?: string })._contentAssetId ||
            '',
    ).trim();
    const inputVideoPlayUrl = isVideoNode ? pickInputImageVideoPlayUrl(node) : '';

    useEffect(() => {
        if (!isAudioNode) {
            setAudioPlayUrl((prev) => (prev ? '' : prev));
            return;
        }
        const sync = pickInputImageAudioPlayUrl(node);
        if (sync && !contentStore.isContentRef(sync)) {
            setAudioPlayUrl(sync);
            return;
        }
        let cancelled = false;
        const assetId = audioAssetIdSetting;
        void (async () => {
            const refCandidate =
                typeof node.content === 'string' && contentStore.isContentRef(node.content)
                    ? node.content
                    : '';
            if (refCandidate) {
                try {
                    const loaded = await contentStore.getForZoom(contentStore.extractId(refCandidate), 0.25);
                    if (!cancelled && loaded) {
                        setAudioPlayUrl(loaded);
                        return;
                    }
                } catch {
                    /* ignore */
                }
            }
            if (!assetId) return;
            try {
                const { assetStore } = await import('../../utils/assetStore');
                const url = await assetStore.getAssetUrl(assetId, node.content);
                if (!cancelled && url) setAudioPlayUrl(url);
            } catch {
                /* ignore */
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [isAudioNode, node.id, node.content, audioUrlSetting, audioAssetIdSetting]);

    if (lastMediaRevisionRef.current !== mediaRevision) {
        lastMediaRevisionRef.current = mediaRevision;
        lastSrcRef.current = '';
    }
    if (
        resolved.trim() &&
        !isOssUploading &&
        !contentStore.isContentRef(resolved.trim())
    ) {
        lastSrcRef.current = resolved;
    }
    const resolvedTrimmed = resolved.trim();
    const localUploadPreview = [
        (node.settings as Record<string, unknown> | undefined)?._canvasDisplayPreviewUrl,
        node.videoPosterUrl,
        (node.settings as Record<string, unknown> | undefined)?.videoPosterUrl,
    ]
        .map((u) => String(u || '').trim())
        .find((u) => isLikelyImageDisplayUrl(u)) || '';
    const preferLocalUploadPreview =
        (isOssUploading || isCropSplitPending) &&
        (localUploadPreview.startsWith('blob:') || localUploadPreview.startsWith('data:image'));
    const src = preferLocalUploadPreview
        ? localUploadPreview
        : isOssUploading || isCropSplitPending
            ? resolvedTrimmed || localUploadPreview
            : contentStore.isContentRef(resolvedTrimmed)
              ? lastSrcRef.current
              : resolvedTrimmed || lastSrcRef.current;

    useEffect(() => {
        if (!setNodes || boxSelectLightShell || isOssUploading) return;
        if (mediaType !== 'video') return;
        if (src.trim()) return;
        scheduleOssVideoPosterHealIfNeeded(node, setNodes);
    }, [node, setNodes, src, mediaType, boxSelectLightShell, isOssUploading]);

    const applyIntrinsicFit = useCallback(
        (intrinsicW: number, intrinsicH: number) => {
            if (!setNodes || intrinsicW <= 0 || intrinsicH <= 0) return;
            const settings = (node.settings || {}) as Record<string, unknown>;
            if (settings.hasCustomSize === true) return;
            applyCanvasNodeInputImageFitLive({
                nodeId: node.id,
                intrinsicW,
                intrinsicH,
                setNodes,
                currentWidth: node.width,
                currentHeight: node.height,
                hasCustomSize: false,
            });
        },
        [node.id, node.width, node.height, setNodes],
    );

    useEffect(() => {
        if (!setNodes || isAudioNode || boxSelectLightShell) return;
        const settings = (node.settings || {}) as Record<string, unknown>;
        if (settings.hasCustomSize === true) return;

        const parsed = parsePreviewSizeLabel(settings.imageSize);
        if (parsed) {
            applyIntrinsicFit(parsed.w, parsed.h);
            return;
        }

        const displaySrc = src.trim() || String(node.content || '').trim();
        if (!displaySrc && getInputImageNodeMediaType(node) !== 'video') return;

        let cancelled = false;
        let started = false;

        const runProbe = () => {
            if (cancelled || started) return;
            started = true;
            void (async () => {
                const dimensions = await probeInputImageNodeIntrinsicDimensions(node, displaySrc);
                if (cancelled || !dimensions || dimensions.width <= 0 || dimensions.height <= 0) return;
                applyIntrinsicFit(dimensions.width, dimensions.height);
            })();
        };

        const unsubProbeWindow = subscribeCanvasMediaProbeWindow(() => {
            if (!cancelled) runProbe();
        });

        return () => {
            cancelled = true;
            unsubProbeWindow();
        };
    }, [
        applyIntrinsicFit,
        boxSelectLightShell,
        isAudioNode,
        node.id,
        node.content,
        node.width,
        node.height,
        inputVideoPlayUrl,
        (node.settings as { imageSize?: unknown; hasCustomSize?: boolean } | undefined)?.imageSize,
        (node.settings as { hasCustomSize?: boolean } | undefined)?.hasCustomSize,
        mediaType,
        setNodes,
        src,
    ]);

    if (isAudioNode) {
        const st = (node.settings || {}) as Record<string, unknown>;
        const waveformSourceUrl =
            typeof st.audioUrl === 'string' && /^https?:\/\//i.test(st.audioUrl) ? st.audioUrl : undefined;
        return (
            <div className="flex h-full w-full min-h-0 items-stretch pointer-events-auto">
                <AudioStripPlayer
                    playbackId={node.id}
                    audioUrl={audioPlayUrl}
                    waveformSourceUrl={waveformSourceUrl}
                    isDark={isDark}
                    fileName={node.prompt}
                    formatLabel={
                        typeof st.inputImageAudioFormat === 'string'
                            ? st.inputImageAudioFormat
                            : undefined
                    }
                    cornerLabel={
                        typeof st.musicTitle === 'string' ? st.musicTitle : node.nodeName || undefined
                    }
                    className="w-full"
                />
            </div>
        );
    }

    if ((isOssUploading || isCropSplitPending) && !isLikelyImageDisplayUrl(src)) {
        return (
            <InputImageUploadingState
                isDark={isDark}
                isCropSplitPending={isCropSplitPending}
                isOssUploading={isOssUploading}
                previewUrl={isLikelyImageDisplayUrl(localUploadPreview) ? localUploadPreview : undefined}
                mediaType={mediaType}
            />
        );
    }

    const auxEmptyHint = (() => {
        if (src.trim()) return undefined;
        const st = (node.settings || {}) as Record<string, unknown>;
        const isAux = isAuxImageResultInputImageNode(node);
        if (isAux || isAuxImageResultPending(node)) {
            if (
                st._eraseResultNode === true ||
                String(node.nodeName || '').includes('智能擦除')
            ) {
                return '配置参数生成擦除图像';
            }
            return '配置参数生成扩图图像';
        }
        const hasStoredMedia = Boolean(
            (typeof node.content === 'string' && node.content.trim()) ||
                node.thumbnailUrl ||
                st._canvasDisplayPreviewUrl ||
                st._auxPendingPlaceholderUrl ||
                st._localCacheAssetId ||
                st._contentAssetId ||
                st._assetId,
        );
        if (hasStoredMedia) return '图片加载中…';
        return undefined;
    })();
    const showAuxPendingOverlay = isAuxImageResultPending(node);
    const hideExpandSourceUnderlay = shouldHideAuxPendingSourcePreview(node);
    const overlaySrc = hideExpandSourceUnderlay
        ? undefined
        : pickAuxGenerationOverlaySrc(node, src);
    const thumbSrc = hideExpandSourceUnderlay ? '' : src;

    return (
        <div
            className="relative h-full w-full"
        >
            <CanvasMediaThumbShell
                src={thumbSrc}
                isDark={isDark}
                nodeType="input-image"
                nodeId={node.id}
                worldWidth={node.width}
                worldHeight={node.height}
                mediaType={
                    String((node.settings as Record<string, unknown> | undefined)?.mediaType || '') === '3d'
                        ? '3d'
                        : isLikelyImageDisplayUrl(src) && src === localUploadPreview
                            ? 'image'
                            : getInputImageNodeMediaType(node)
                }
                emptyHint={auxEmptyHint}
                generating={showAuxPendingOverlay}
                loadingOverlayActive={loadingOverlayActive ?? showAuxPendingOverlay}
                onRevealStart={onRevealStart}
                onIntrinsicMediaDimensions={applyIntrinsicFit}
                onMediaLoad={onMediaLoad}
                onMediaError={(failedSrc) => {
                    onMediaError();
                    if (
                        setNodes &&
                        !boxSelectLightShell &&
                        !isOssUploading &&
                        mediaType === 'video' &&
                        !isCanvasLocalCacheMode() &&
                        failedSrc &&
                        /^https?:\/\//i.test(failedSrc)
                    ) {
                        scheduleBrokenOssVideoPosterHeal(node, failedSrc, setNodes);
                    }
                }}
                matteColor={matteColor}
            />
            {String((node.settings as Record<string, unknown> | undefined)?.mediaType || '') === '3d' && thumbSrc ? (
                <div className="pointer-events-none absolute left-2 top-2 z-[3] flex items-center gap-1">
                    <div className="rounded-full bg-black/55 px-2 py-0.5 text-[10px] text-white/80">3D</div>
                    {Boolean(
                        (node.settings as Record<string, unknown> | undefined)?._ossUrlOnlyMode ||
                            (node.settings as Record<string, unknown> | undefined)?._globalOssUrlOnly ||
                            (node.settings as Record<string, unknown> | undefined)?._ossThumbnailUrl,
                    ) ? (
                        <div className="rounded-full bg-blue-600/80 px-2 py-0.5 text-[10px] text-white">OSS</div>
                    ) : null}
                </div>
            ) : null}
            {(isOssUploading || isCropSplitPending) && src.trim() ? (
                <InputImageUploadBusyOverlay />
            ) : null}
            {showAuxPendingOverlay ? (
                <div
                    className="pointer-events-none absolute inset-0 z-[60] overflow-hidden rounded-2xl"
                    data-aux-gen-progress-layer
                    aria-hidden
                >
                    <GenerationNodeOverlay
                        seed={`${node.id}-expand`}
                        src={overlaySrc}
                        className={overlaySrc ? 'qiaodoumayi-generation-overlay--poster' : ''}
                    />
                </div>
            ) : null}
            {showHoverVideo && hoverVideoSrc ? (
                    <CanvasHoverVideo
                        playing={hoverVideoPlaying}
                    src={getVideoDisplayUrl(hoverVideoSrc) || hoverVideoSrc}
                    poster={src || undefined}
                    clipStart={hoverClip.active ? hoverClip.start : undefined}
                    clipEnd={hoverClip.active ? hoverClip.end ?? undefined : undefined}
                />
            ) : null}
        </div>
    );
}
