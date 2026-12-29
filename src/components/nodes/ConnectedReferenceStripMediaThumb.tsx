/**
 * 连线参考图条缩略图：视频优先静态封面，图片走 LazyContent / OSS 直连
 */
import React, { memo, useState, useEffect, useMemo, useRef } from 'react';
import { Video, ImageIcon, Music } from 'lucide-react';
import type { CanvasNode } from '../../types';
import { useLazyContent } from '../../hooks/useLazyContent';
import { contentStore } from '../../utils/contentStore';
import {
    inferReferenceStripMediaType,
    canDisplayConnectedRefImmediately,
    coerceReferenceStripLightImageUrl,
    isConnectedRefOssDirectDisplayUrl,
    resolveConnectedRefOssDirectDisplayUrl,
    resolveReferenceStripSyncDisplayUrl,
    resolveReferenceStripVideoPlayUrl,
    resolveReferenceStripVideoPosterUrl,
    resolveReferenceStripAudioPlayUrl,
    LOCAL_ASSET_REF_PREFIX,
    type ReferenceStripMediaType,
    isReferenceStripPosterImage,
    parseAssetPrefixedUrl,
    parseBareReferenceAssetId,
    parseLocalAssetRefUrl,
    resolveConnectedRefAssetId,
    pickReferenceStripEffectiveDisplayUrl,
    collectReferenceStripLocalAssetIds,
    isReferenceStripDisplayUsableUrl,
} from '../../utils/connectedReferenceStripUtils';
import { getVideoDisplayUrl } from '../../utils/helpers';
import { isCanvasLocalCacheMode, isTauriLocalPreviewDisplayUrl } from '../../utils/canvasStorageMode';
import { acceptCanvasLightShellDisplayUrl } from '../../utils/canvasDisplayLoadPolicy';
import { getCanvasImageLoadingProps } from '../../utils/canvasImageDecodePriority';
import {
    recoverCompactUiThumbnailImage,
    resolveCompactUiThumbnailUrl,
} from '../../utils/ossThumbLodUrl';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


function StripChipShell({
    isDark,
    className,
    children,
}: {
    isDark?: boolean;
    className?: string;
    children?: React.ReactNode;
}) {
    useUiLanguage();
    return (
        <div
            className={`flex h-full w-full items-center justify-center ${
                isDark ? 'bg-zinc-800/80' : 'bg-zinc-200/80'
            } ${className ?? ''}`}
        >
            {children}
        </div>
    );
}

function sourceThumbSig(node?: CanvasNode | null): string {
    if (!node) return '';
    const st = (node.settings || {}) as Record<string, unknown>;
    return [
        node.id,
        node.content || '',
        node.videoPosterUrl || '',
        st.videoPosterUrl || '',
        st.thumbnailUrl || '',
        st._assetId || '',
        st._localCacheAssetId || '',
    ].join('|');
}

function sameAssetIds(a?: readonly string[], b?: readonly string[]): boolean {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    return a.every((id, i) => id === b[i]);
}

export interface ConnectedReferenceStripMediaThumbProps {
    rawUrl: string;
    displaySrc: string;
    mediaType?: ReferenceStripMediaType;
    sourceNode?: CanvasNode | null;
    alt: string;
    className?: string;
    isDark?: boolean;
    isLoading?: boolean;
    useThumbnail?: boolean;
    preferConstantDisplay?: boolean;
    blobRecoveryAssetIds?: string[];
    onBlobRecovered?: (newUrl: string) => void;
}

const StripImageThumbInner: React.FC<{
    src: string;
    alt: string;
    className?: string;
    isDark?: boolean;
    useThumbnail?: boolean;
    preferConstantDisplay?: boolean;
    blobRecoveryAssetIds?: string[];
    onBlobRecovered?: (newUrl: string) => void;
}> = ({
    src,
    alt,
    className,
    isDark,
    useThumbnail,
    preferConstantDisplay,
    blobRecoveryAssetIds,
    onBlobRecovered,
}) => {
    useUiLanguage();
    const syncFromRef = resolveCompactUiThumbnailUrl((() => {
        if (contentStore.isContentRef(src)) {
            const cached = contentStore.getFromCacheSync(contentStore.extractId(src));
            if (cached && !contentStore.isContentRef(cached)) return cached;
        }
        return src;
    })());

    const { content, hasError } = useLazyContent(syncFromRef, {
        useThumbnail,
        preferConstantDisplay,
        nodeType: 'input-image',
        blobRecoveryAssetIds,
        onBlobUrlRecovered: onBlobRecovered,
        allowSessionBlob: true,
    });
    const [recovered, setRecovered] = useState<string | null>(null);
    const [localAssetDisplay, setLocalAssetDisplay] = useState<string | null>(null);
    const [forceLocalAsset, setForceLocalAsset] = useState(false);
    const blobRecoveryKey = (blobRecoveryAssetIds ?? []).filter(Boolean).join('\0');
    useEffect(() => {
        setRecovered(null);
        setForceLocalAsset(false);
    }, [src]);
    useEffect(() => {
        const assetIds = blobRecoveryKey ? blobRecoveryKey.split('\0') : [];
        if (assetIds.length === 0 || (syncFromRef && !forceLocalAsset && !hasError)) {
            setLocalAssetDisplay(null);
            return;
        }

        let cancelled = false;
        let releaseLocalDisplay: (() => void) | null = null;

        void (async () => {
            try {
                const { resolveLocalCachedDisplayUrlLease } = await import('../../utils/historyLocalAssetResolve');
                for (const assetId of assetIds) {
                    const resolved = await resolveLocalCachedDisplayUrlLease(assetId);
                    if (cancelled) {
                        resolved?.release();
                        return;
                    }
                    if (resolved?.displayUrl) {
                        releaseLocalDisplay = resolved.release;
                        setLocalAssetDisplay(resolved.displayUrl);
                        return;
                    }
                }
                if (!cancelled) {
                    setLocalAssetDisplay(null);
                }
            } catch {
                if (!cancelled) {
                    setLocalAssetDisplay(null);
                }
            }
        })();

        return () => {
            cancelled = true;
            releaseLocalDisplay?.();
        };
    }, [syncFromRef, blobRecoveryKey, forceLocalAsset, hasError]);

    const lazyContentDisplay =
        typeof content === 'string' && content.trim().length > 0 ? content.trim() : undefined;
    const nextDisplay = forceLocalAsset
        ? localAssetDisplay ?? undefined
        : recovered ?? lazyContentDisplay ?? localAssetDisplay ?? undefined;
    const lastGoodRef = useRef<string | undefined>(undefined);
    if (nextDisplay) lastGoodRef.current = nextDisplay;
    const displaySrc = nextDisplay || lastGoodRef.current;

    if (displaySrc) {
        return (
            <img
                src={displaySrc}
                className={className}
                alt={alt}
                {...getCanvasImageLoadingProps(true)}
                draggable={false}
                onError={async (event) => {
                    if (recoverCompactUiThumbnailImage(event.currentTarget)) return;
                    if (!blobRecoveryAssetIds?.length) {
                        lastGoodRef.current = undefined;
                        setRecovered(null);
                        return;
                    }
                    const url = recovered ?? lazyContentDisplay;
                    if (!url?.startsWith('blob:')) {
                        lastGoodRef.current = undefined;
                        setRecovered(null);
                        setForceLocalAsset(true);
                        return;
                    }
                    const { recoverDeadBlobUrl } = await import('../../utils/helpers');
                    const next = await recoverDeadBlobUrl(url, blobRecoveryAssetIds);
                    if (next) {
                        setRecovered(next);
                        onBlobRecovered?.(next);
                        return;
                    }
                    lastGoodRef.current = undefined;
                    setRecovered(null);
                }}
            />
        );
    }

    if (hasError) {
        return (
            <StripChipShell isDark={isDark} className={className}>
                <ImageIcon size={12} className="text-zinc-500" />
            </StripChipShell>
        );
    }

    return <StripChipShell isDark={isDark} className={className} />;
};

const StripVideoThumb: React.FC<{
    posterUrl?: string;
    alt: string;
    className?: string;
    isDark?: boolean;
}> = ({ posterUrl, alt, className, isDark }) => {
    useUiLanguage();
    const [posterFailed, setPosterFailed] = useState(false);
    const lastPosterRef = useRef<string | undefined>(undefined);
    if (posterUrl) lastPosterRef.current = posterUrl;
    const shownPoster = posterUrl || lastPosterRef.current;

    useEffect(() => {
        setPosterFailed(false);
    }, [posterUrl]);

    if (shownPoster && !posterFailed) {
        return (
            <div className="relative h-full w-full">
                <img
                    src={resolveCompactUiThumbnailUrl(shownPoster)}
                    className={className}
                    alt={alt}
                    {...getCanvasImageLoadingProps(true)}
                    draggable={false}
                    onError={(event) => {
                        if (recoverCompactUiThumbnailImage(event.currentTarget)) return;
                        setPosterFailed(true);
                    }}
                />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/30">
                    <Video size={14} className="text-white" />
                </div>
            </div>
        );
    }

    // 没有封面时保留占位，不为每一枚上游 chip 同时创建视频解码器。

    return (
        <StripChipShell isDark={isDark} className={className}>
            <Video size={12} className="text-zinc-500" />
        </StripChipShell>
    );
};

const VideoLocalAssetThumbInner: React.FC<{
    alt: string;
    className?: string;
    isDark?: boolean;
    blobRecoveryAssetIds?: string[];
}> = ({ alt, className, isDark, blobRecoveryAssetIds }) => {
    useUiLanguage();
    const [posterUrl, setPosterUrl] = useState<string | null>(null);
    const lastPosterRef = useRef<string | null>(null);
    const blobRecoveryKey = (blobRecoveryAssetIds ?? []).filter(Boolean).join('\0');

    useEffect(() => {
        const assetIds = blobRecoveryKey ? blobRecoveryKey.split('\0') : [];
        if (assetIds.length === 0) {
            setPosterUrl(null);
            return;
        }

        let cancelled = false;
        let releaseLocalDisplay: (() => void) | null = null;

        void (async () => {
            try {
                const { isCanvasLocalCacheMode } = await import('../../utils/canvasStorageMode');
                const localMode = isCanvasLocalCacheMode();
                const {
                    resolveLocalCachedDisplayUrlLease,
                    ensureLocalPreviewDisplayUrl,
                } = await import('../../utils/historyLocalAssetResolve');
                for (const assetId of assetIds) {
                    // 本地缓存：只认磁盘 preview，禁止 <video src=mp4> 抽 64px 封面（会把整段顶进堆）
                    if (localMode) {
                        const diskPoster =
                            (await ensureLocalPreviewDisplayUrl(assetId, {
                                maxDim: 256,
                                allowVideoOriginal: false,
                            })) || '';
                        if (cancelled) return;
                        if (diskPoster && isReferenceStripPosterImage(diskPoster, 'video')) {
                            setPosterUrl(diskPoster);
                            return;
                        }
                        continue;
                    }
                    const resolved = await resolveLocalCachedDisplayUrlLease(assetId);
                    if (cancelled) {
                        resolved?.release();
                        return;
                    }
                    if (!resolved?.originalUrl) continue;
                    releaseLocalDisplay = resolved.release;
                    const playUrl = getVideoDisplayUrl(resolved.originalUrl) || resolved.originalUrl;
                    const posterCandidate = pickReferenceStripEffectiveDisplayUrl([resolved.displayUrl]);
                    const poster =
                        posterCandidate &&
                        posterCandidate !== playUrl &&
                        isReferenceStripPosterImage(posterCandidate, 'video')
                            ? posterCandidate
                            : null;
                    if (cancelled) {
                        resolved.release();
                        return;
                    }
                    setPosterUrl(poster);
                    return;
                }
                if (!cancelled) {
                    setPosterUrl(null);
                }
            } catch {
                if (!cancelled) {
                    setPosterUrl(null);
                }
            }
        })();

        return () => {
            cancelled = true;
            releaseLocalDisplay?.();
        };
    }, [blobRecoveryKey]);

    if (posterUrl) lastPosterRef.current = posterUrl;
    const shownPoster = posterUrl || lastPosterRef.current;

    if (shownPoster) {
        return (
            <StripVideoThumb
                posterUrl={shownPoster}
                alt={alt}
                className={className}
                isDark={isDark}
            />
        );
    }

    return (
        <StripChipShell isDark={isDark} className={className}>
            <Video size={12} className="text-zinc-500" />
        </StripChipShell>
    );
};

function ConnectedReferenceStripMediaThumbInner({
    rawUrl,
    displaySrc,
    mediaType: declaredType,
    sourceNode,
    alt,
    className = 'h-full w-full object-cover',
    isDark,
    isLoading,
    useThumbnail = true,
    preferConstantDisplay = true,
    blobRecoveryAssetIds,
    onBlobRecovered,
}: ConnectedReferenceStripMediaThumbProps) {
    useUiLanguage();
    const resolvedType: ReferenceStripMediaType =
        declaredType === 'image' || declaredType === 'video' || declaredType === 'audio'
            ? declaredType
            : sourceNode?.type === 'gen-image'
              ? 'image'
              : inferReferenceStripMediaType(rawUrl, declaredType, sourceNode);
    const syncDisplay = resolveReferenceStripSyncDisplayUrl(displaySrc || rawUrl, sourceNode);
    const effectiveDisplay = pickReferenceStripEffectiveDisplayUrl([syncDisplay, displaySrc, rawUrl]);

    const derivedLocalAssetIds = useMemo(
        () => collectReferenceStripLocalAssetIds(sourceNode, rawUrl, blobRecoveryAssetIds),
        [blobRecoveryAssetIds, rawUrl, sourceNode],
    );
    const [ossDirectFailed, setOssDirectFailed] = useState(false);
    useEffect(() => {
        setOssDirectFailed(false);
    }, [effectiveDisplay, rawUrl]);

    const rawNeedsLocalResolve =
        isCanvasLocalCacheMode() &&
        (rawUrl.startsWith(LOCAL_ASSET_REF_PREFIX) ||
            Boolean(parseAssetPrefixedUrl(rawUrl)) ||
            Boolean(parseBareReferenceAssetId(rawUrl)) ||
            Boolean(parseLocalAssetRefUrl(rawUrl)));

    const hasLocalAssetRecovery =
        derivedLocalAssetIds.length > 0 ||
        rawNeedsLocalResolve ||
        (isCanvasLocalCacheMode() &&
            Boolean(sourceNode?.settings?._assetId || sourceNode?.settings?._localCacheAssetId));

    const effectiveDisplayUsable = isReferenceStripDisplayUsableUrl(effectiveDisplay);
    const effectiveIsImmediateLightShell =
        effectiveDisplayUsable &&
        (canDisplayConnectedRefImmediately(effectiveDisplay) ||
            isTauriLocalPreviewDisplayUrl(effectiveDisplay) ||
            Boolean(acceptCanvasLightShellDisplayUrl(effectiveDisplay)));

    // 已有盘上 preview / 轻壳 URL：直接 <img>，勿再走 useLazyContent / 本地解析转圈（对齐 OSS 直连策略）
    if (resolvedType === 'image' && effectiveIsImmediateLightShell && !ossDirectFailed) {
        const rawSrc = isConnectedRefOssDirectDisplayUrl(effectiveDisplay)
            ? resolveConnectedRefOssDirectDisplayUrl(effectiveDisplay)
            : effectiveDisplay;
        const src = coerceReferenceStripLightImageUrl(rawSrc);
        if (!src) {
            return (
                <StripChipShell isDark={isDark}>
                    <ImageIcon size={12} className="text-zinc-500" />
                </StripChipShell>
            );
        }
        return (
            <img
                src={resolveCompactUiThumbnailUrl(src)}
                className={className}
                alt={alt}
                {...getCanvasImageLoadingProps(true)}
                draggable={false}
                onError={(event) => {
                    if (derivedLocalAssetIds.length > 0) {
                        setOssDirectFailed(true);
                        return;
                    }
                    recoverCompactUiThumbnailImage(event.currentTarget);
                }}
            />
        );
    }

    const shouldResolveFromLocalAsset =
        resolvedType !== 'audio' &&
        hasLocalAssetRecovery &&
        !effectiveIsImmediateLightShell &&
        (!effectiveDisplayUsable ||
            effectiveDisplay.startsWith(LOCAL_ASSET_REF_PREFIX) ||
            (rawNeedsLocalResolve && !effectiveDisplayUsable) ||
            (!canDisplayConnectedRefImmediately(effectiveDisplay) &&
                !contentStore.isContentRef(effectiveDisplay)));

    if (shouldResolveFromLocalAsset) {
        if (resolvedType === 'video') {
            return (
                <VideoLocalAssetThumbInner
                    alt={alt}
                    className={className}
                    isDark={isDark}
                    blobRecoveryAssetIds={derivedLocalAssetIds}
                />
            );
        }
        return (
            <StripImageThumbInner
                src={effectiveDisplayUsable ? effectiveDisplay : ''}
                alt={alt}
                className={className}
                isDark={isDark}
                useThumbnail={useThumbnail}
                preferConstantDisplay={preferConstantDisplay}
                blobRecoveryAssetIds={derivedLocalAssetIds}
                onBlobRecovered={onBlobRecovered}
            />
        );
    }

    // 已有可展示 URL 时不要被父级 isResolvingLocalRef 挡住；无 URL 时只留底色，不转圈闪黑
    if (isLoading && !effectiveDisplayUsable) {
        return <StripChipShell isDark={isDark} />;
    }

    if (resolvedType === 'video') {
        const videoPlayUrl = resolveReferenceStripVideoPlayUrl(rawUrl, effectiveDisplay, sourceNode);
        const posterUrl = pickReferenceStripEffectiveDisplayUrl([
            resolveReferenceStripVideoPosterUrl(rawUrl, effectiveDisplay, sourceNode),
        ]);
        const playUrl =
            videoPlayUrl && isReferenceStripDisplayUsableUrl(videoPlayUrl) ? videoPlayUrl : undefined;

        if (posterUrl || playUrl) {
            return (
                <StripVideoThumb
                    posterUrl={
                        posterUrl
                            ? isConnectedRefOssDirectDisplayUrl(posterUrl)
                                ? resolveConnectedRefOssDirectDisplayUrl(posterUrl)
                                : posterUrl
                            : undefined
                    }
                    alt={alt}
                    className={className}
                    isDark={isDark}
                />
            );
        }

        if (hasLocalAssetRecovery && derivedLocalAssetIds.length > 0) {
            return (
                <VideoLocalAssetThumbInner
                    alt={alt}
                    className={className}
                    isDark={isDark}
                    blobRecoveryAssetIds={derivedLocalAssetIds}
                />
            );
        }

        return (
            <StripChipShell isDark={isDark}>
                <Video size={12} className="text-zinc-500" />
            </StripChipShell>
        );
    }

    if (resolvedType === 'audio') {
        const audioPlayUrl = resolveReferenceStripAudioPlayUrl(rawUrl, effectiveDisplay, sourceNode);
        return (
            <div
                className={`relative flex h-full w-full items-center justify-center ${
                    isDark ? 'bg-zinc-800' : 'bg-zinc-200'
                }`}
                title={audioPlayUrl ? tUi("音频引用") : tUi("音频")}
            >
                <Music size={14} className={isDark ? 'text-green-400' : 'text-green-600'} />
            </div>
        );
    }

    const imageSrc = effectiveDisplayUsable
        ? coerceReferenceStripLightImageUrl(effectiveDisplay)
        : '';
    // content_ref 大图（超过内联 dataURL 上限）没有同步可绑的地址：交给缩略图懒加载（useThumbnail），不要直接落成空图标
    if (!imageSrc && contentStore.isContentRef(rawUrl)) {
        return (
            <StripImageThumbInner
                src={rawUrl}
                alt={alt}
                className={className}
                isDark={isDark}
                useThumbnail
                preferConstantDisplay={preferConstantDisplay}
                blobRecoveryAssetIds={derivedLocalAssetIds.length ? derivedLocalAssetIds : blobRecoveryAssetIds}
                onBlobRecovered={onBlobRecovered}
            />
        );
    }
    if (!imageSrc) {
        if (hasLocalAssetRecovery && derivedLocalAssetIds.length > 0) {
            return (
                <StripImageThumbInner
                    src=""
                    alt={alt}
                    className={className}
                    isDark={isDark}
                    useThumbnail={useThumbnail}
                    preferConstantDisplay={preferConstantDisplay}
                    blobRecoveryAssetIds={derivedLocalAssetIds}
                    onBlobRecovered={onBlobRecovered}
                />
            );
        }
        return (
            <StripChipShell isDark={isDark}>
                <ImageIcon size={12} className="text-zinc-500" />
            </StripChipShell>
        );
    }

    if (ossDirectFailed && derivedLocalAssetIds.length > 0) {
        return (
            <StripImageThumbInner
                src=""
                alt={alt}
                className={className}
                isDark={isDark}
                useThumbnail={useThumbnail}
                preferConstantDisplay={preferConstantDisplay}
                blobRecoveryAssetIds={derivedLocalAssetIds}
                onBlobRecovered={onBlobRecovered}
            />
        );
    }

    if (isConnectedRefOssDirectDisplayUrl(imageSrc)) {
        return (
            <img
                src={resolveCompactUiThumbnailUrl(resolveConnectedRefOssDirectDisplayUrl(imageSrc))}
                className={className}
                alt={alt}
                {...getCanvasImageLoadingProps(true)}
                draggable={false}
                onError={(event) => {
                    if (derivedLocalAssetIds.length > 0) {
                        setOssDirectFailed(true);
                        return;
                    }
                    recoverCompactUiThumbnailImage(event.currentTarget);
                }}
            />
        );
    }

    return (
        <StripImageThumbInner
            src={imageSrc}
            alt={alt}
            className={className}
            isDark={isDark}
            useThumbnail={useThumbnail}
            preferConstantDisplay={preferConstantDisplay}
            blobRecoveryAssetIds={derivedLocalAssetIds.length ? derivedLocalAssetIds : blobRecoveryAssetIds}
            onBlobRecovered={onBlobRecovered}
        />
    );
}

export const ConnectedReferenceStripMediaThumb = memo(ConnectedReferenceStripMediaThumbInner, (prev, next) =>
    prev.rawUrl === next.rawUrl &&
    prev.displaySrc === next.displaySrc &&
    prev.mediaType === next.mediaType &&
    prev.sourceNode?.id === next.sourceNode?.id &&
    sourceThumbSig(prev.sourceNode) === sourceThumbSig(next.sourceNode) &&
    prev.alt === next.alt &&
    prev.className === next.className &&
    prev.isDark === next.isDark &&
    prev.isLoading === next.isLoading &&
    prev.useThumbnail === next.useThumbnail &&
    prev.preferConstantDisplay === next.preferConstantDisplay &&
    sameAssetIds(prev.blobRecoveryAssetIds, next.blobRecoveryAssetIds),
);
