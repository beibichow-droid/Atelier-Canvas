import { useEffect, useState } from 'react';
import { CopyPlus, Maximize2, Play, Star, Trash2 } from 'lucide-react';
import { localCacheManager } from '../../../hooks/useCacheDirectory';
import {
    isLikelyImageDisplayUrl,
    isLikelyVideoDisplayUrl,
    isOssPublicHttpUrl,
} from '../../../utils/globalOssMaterial';
import {
    isCanvasLocalCacheMode,
    isTauriLocalOriginalImageUrl,
    isTauriLocalPreviewDisplayUrl,
} from '../../../utils/canvasStorageMode';
import {
    isSafeMediaElementSrc,
    pickCompactOssVideoPlaybackUrl,
    type CompactGenResultEntry,
} from '../../../utils/compactGenVersions';
import { compactResultStackPose } from './compactResultExpandLayout';
import { tUi, useUiLanguage } from '../../../i18n/uiLanguage';


function isImagePosterSrc(url: string | undefined | null): boolean {
    const u = typeof url === 'string' ? url.trim() : '';
    if (!u || !isSafeMediaElementSrc(u)) return false;
    if (u.startsWith('data:image')) return true;
    if (u.startsWith('blob:') || u.startsWith('data:video')) return false;
    if (isLikelyVideoDisplayUrl(u)) return false;
    return isLikelyImageDisplayUrl(u) || isTauriLocalPreviewDisplayUrl(u);
}

function isPlayableVideoSrc(url: string | undefined | null): url is string {
    const u = typeof url === 'string' ? url.trim() : '';
    return Boolean(u && isSafeMediaElementSrc(u) && isLikelyVideoDisplayUrl(u));
}

export function pickExpandCardImageSrc(entry: CompactGenResultEntry): string {
    if (entry.mediaType === 'video') {
        return (
            [entry.videoPosterUrl, entry.thumbnailUrl, entry.ossThumbnailUrl].find((u) =>
                isImagePosterSrc(u),
            ) || ''
        );
    }
    const preferOssThumb =
        entry.globalOssUrlOnly ||
        (entry.ossThumbnailUrl && isOssPublicHttpUrl(entry.ossThumbnailUrl));
    const raw = preferOssThumb
        ? entry.ossThumbnailUrl || entry.thumbnailUrl || entry.content
        : entry.thumbnailUrl || entry.content || entry.ossThumbnailUrl || entry.originalUrl;
    if (!isSafeMediaElementSrc(raw)) return '';
    if (isTauriLocalOriginalImageUrl(raw)) return '';
    return raw;
}

export function pickExpandCardVideoSrc(entry: CompactGenResultEntry): string {
    if (entry.mediaType !== 'video') return '';
    return (
        pickCompactOssVideoPlaybackUrl(entry.ossRemoteUrl, entry.originalUrl, entry.content) ||
        [entry.ossRemoteUrl, entry.originalUrl, entry.content].find((u) => isPlayableVideoSrc(u)) ||
        ''
    );
}

function pickLocalAssetImageSrcSync(entry: CompactGenResultEntry): string {
    if (!isCanvasLocalCacheMode()) return '';
    // 必须先按本槽 assetId 取 preview，禁止先读 previewAssetId 误打到最新一张
    const ids = [entry.assetId, entry.previewAssetId].filter(
        (id): id is string => typeof id === 'string' && id.trim().length > 0,
    );
    for (const id of ids) {
        const cached = localCacheManager.getCachedAssetUrlSync(id);
        if (!cached || !isSafeMediaElementSrc(cached)) continue;
        if (isTauriLocalOriginalImageUrl(cached)) continue;
        if (entry.mediaType === 'video') {
            if (isImagePosterSrc(cached) || isTauriLocalPreviewDisplayUrl(cached)) return cached;
            continue;
        }
        if (isTauriLocalPreviewDisplayUrl(cached) || isSafeMediaElementSrc(cached)) return cached;
    }
    return '';
}

function pickLocalAssetVideoSrcSync(entry: CompactGenResultEntry): string {
    if (entry.mediaType !== 'video' || !isCanvasLocalCacheMode()) return '';
    const id = typeof entry.assetId === 'string' ? entry.assetId.trim() : '';
    if (!id) return '';
    const cached = localCacheManager.getCachedAssetUrlSync(id);
    return isPlayableVideoSrc(cached) ? cached : '';
}

export function GenResultExpandCard({
    entry,
    left,
    top,
    width,
    height,
    isDark,
    expanded = true,
    fanIndex = 0,
    onUse,
    onRemove,
    onView,
    onApply,
}: {
    entry: CompactGenResultEntry;
    left: number;
    top: number;
    width: number;
    height: number;
    isDark: boolean;
    expanded?: boolean;
    fanIndex?: number;
    onUse: () => void;
    onRemove: () => void;
    onView?: (card: HTMLElement) => void;
    onApply?: () => void;
}) {
    useUiLanguage();
    const syncImage = pickLocalAssetImageSrcSync(entry) || pickExpandCardImageSrc(entry);
    const syncVideo = pickLocalAssetVideoSrcSync(entry) || pickExpandCardVideoSrc(entry);
    const [imageSrc, setImageSrc] = useState(syncImage);
    const [videoSrc, setVideoSrc] = useState(syncVideo);
    const [imageBroken, setImageBroken] = useState(false);
    const [videoBroken, setVideoBroken] = useState(false);
    const [videoAspect, setVideoAspect] = useState(0);
    // 视频按真实宽高比包边：保持格子高度，宽度跟视频比例
    const cardWidth = videoAspect > 0 ? Math.max(40, Math.round(height * videoAspect)) : width;

    useEffect(() => {
        setImageBroken(false);
        setVideoBroken(false);
        setImageSrc(syncImage);
        setVideoSrc(syncVideo);
        const assetIds = [entry.assetId, entry.previewAssetId].filter(
            (id): id is string => typeof id === 'string' && id.trim().length > 0,
        );
        if (assetIds.length === 0 || !isCanvasLocalCacheMode()) return;
        let cancelled = false;
        void (async () => {
            try {
                const { ensureLocalPreviewDisplayUrl } = await import(
                    '../../../utils/historyLocalAssetResolve'
                );
                for (const id of assetIds) {
                    const url = await ensureLocalPreviewDisplayUrl(id, {
                        maxDim: 512,
                        allowVideoOriginal: false,
                    });
                    if (!cancelled && isImagePosterSrc(url)) {
                        setImageSrc(url as string);
                        return;
                    }
                }
                if (entry.mediaType !== 'video' || cancelled || syncVideo) return;
                await localCacheManager.ensureRestored();
                for (const id of assetIds) {
                    const convertSrc = await localCacheManager.getConvertFileSrcForAsset(id);
                    if (!cancelled && isPlayableVideoSrc(convertSrc)) {
                        setVideoSrc(convertSrc as string);
                        return;
                    }
                }
            } catch {
                /* 保持「资源待恢复」 */
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [syncImage, syncVideo, entry.id, entry.assetId, entry.previewAssetId, entry.mediaType]);

    const stack = compactResultStackPose(Math.min(fanIndex + 1, 3));
    const showImage = expanded && Boolean(imageSrc) && !imageBroken;
    const showVideo = expanded && !showImage && Boolean(videoSrc) && !videoBroken;
    const showEmpty = expanded && !showImage && !showVideo;

    return (
        <div
            data-compact-result-expand
            className={`compact-result-fan-card group absolute left-0 top-0 overflow-hidden rounded-2xl border ${
                expanded
                    ? `z-[40] shadow-xl ${isDark ? 'border-white/15 bg-zinc-950' : 'border-black/10 bg-white'}`
                    : `pointer-events-none ${isDark ? 'border-white/10 bg-[#1f1f1f]' : 'border-black/15 bg-zinc-800'}`
            }`}
            style={{
                width: cardWidth,
                height,
                zIndex: expanded ? 40 : 4 - Math.min(fanIndex, 3),
                opacity: expanded ? 1 : stack.opacity,
                transform: expanded
                    ? `translate(${left}px, ${top}px) rotate(0deg) scale(1)`
                    : `translate(${stack.x}px, ${stack.y}px) rotate(${stack.rotate}deg) scale(${stack.scale})`,
                transitionDelay: expanded ? `${fanIndex * 30}ms` : '0ms',
                boxShadow: expanded
                    ? undefined
                    : isDark
                      ? '0 8px 18px rgba(0,0,0,0.45)'
                      : '0 8px 18px rgba(0,0,0,0.18)',
            }}
            onPointerDown={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (expanded) onUse();
            }}
            onDoubleClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                if (expanded) onView?.(event.currentTarget);
            }}
        >
            {showImage ? (
                <img
                    src={imageSrc}
                    alt=""
                    draggable={false}
                    className="h-full w-full object-contain"
                    onError={() => setImageBroken(true)}
                />
            ) : null}
            {showVideo ? (
                <video
                    src={videoSrc}
                    muted
                    playsInline
                    preload="metadata"
                    className="h-full w-full object-contain bg-black"
                    onLoadedMetadata={(event) => {
                        const video = event.currentTarget;
                        if (video.videoWidth > 0 && video.videoHeight > 0) {
                            setVideoAspect(video.videoWidth / video.videoHeight);
                        }
                        try {
                            if (Number.isFinite(video.duration) && video.duration > 0) {
                                video.currentTime = Math.min(
                                    0.12,
                                    Math.max(0.01, video.duration * 0.02),
                                );
                            }
                        } catch {
                            /* 部分源不允许 seek，仍显示 metadata 首帧 */
                        }
                    }}
                    onError={() => setVideoBroken(true)}
                />
            ) : null}
            {showEmpty ? (
                <div className="flex h-full w-full items-center justify-center text-[10px] text-zinc-500">
                    {tUi("资源待恢复")}</div>
            ) : null}
            {expanded && entry.mediaType === 'video' && (showImage || showVideo) ? (
                <div className="pointer-events-none absolute bottom-2 left-2 flex h-6 w-6 items-center justify-center rounded-full bg-black/55 text-white">
                    <Play size={11} fill="currentColor" />
                </div>
            ) : null}
            {expanded && onApply && (
                <button
                    type="button"
                    title={tUi("另存为画布节点")}
                    className="absolute left-10 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white opacity-0 transition hover:bg-black/80 group-hover:opacity-100"
                    onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        onApply();
                    }}
                >
                    <CopyPlus size={13} />
                </button>
            )}
            {expanded ? (
                <>
                    <button
                        type="button"
                        title={tUi("设为主图")}
                        className="absolute left-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white opacity-0 transition hover:bg-black/80 group-hover:opacity-100"
                        onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            onUse();
                        }}
                    >
                        <Star size={13} />
                    </button>
                    {entry.mediaType === 'image' && onView && (
                        <button
                            type="button"
                            title={tUi("全屏查看")}
                            aria-label={tUi("全屏查看")}
                            className="absolute right-10 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white opacity-0 transition hover:bg-black/80 group-hover:opacity-100 focus-visible:opacity-100"
                            onClick={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                const card = event.currentTarget.closest<HTMLElement>('[data-compact-result-expand]');
                                if (card) onView(card);
                            }}
                            onDoubleClick={(event) => event.stopPropagation()}
                        >
                            <Maximize2 size={13} />
                        </button>
                    )}
                    <button
                        type="button"
                        title={tUi("从节点移除显示（不删历史）")}
                        className="absolute right-2 top-2 z-10 flex h-7 w-7 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white opacity-0 transition hover:bg-red-500/90 hover:text-white group-hover:opacity-100"
                        onClick={(event) => {
                            event.preventDefault();
                            event.stopPropagation();
                            onRemove();
                        }}
                    >
                        <Trash2 size={13} />
                    </button>
                </>
            ) : null}
        </div>
    );
}
