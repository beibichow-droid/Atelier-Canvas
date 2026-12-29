import type { HistoryItem } from '../types';
import { isMuseVideoModel, MUSE_VIDEO_MAX_IMAGES } from './museVideo';
import { isGrokVideoUiModel, isVeo31FastModel, isVeo31LiteModel, METASO_HAPPYWAN_MODEL } from '../config/api.constants';
import { ensureHistoryItemAssetsDownloaded } from './assetDownloader';
import { assetStore } from './assetStore';
import {
    buildHistoryItemPatchFromGlobalOss,
    isGlobalOssUploadEnabled,
    pickGenVideoPlaybackUrl,
    resolveShotMediaDisplayUrl,
    tryResolveGenResultForGlobalOss,
} from './globalOssMaterial';

/** 与 AI 视频节点 connectedReferenceStripSources 默认上限一致 */
export const STORYBOARD_SHOT_MAX_REF_IMAGES = 14;
/** Grok 视频多图引用上限 */
export const STORYBOARD_SHOT_MAX_REF_IMAGES_GROK = 7;

export function getStoryboardShotMaxRefImages(model?: string): number {
    if (model === METASO_HAPPYWAN_MODEL.id) return METASO_HAPPYWAN_MODEL.maxImages;
    if (isMuseVideoModel(model)) return MUSE_VIDEO_MAX_IMAGES;
    if (model && isGrokVideoUiModel(model)) return STORYBOARD_SHOT_MAX_REF_IMAGES_GROK;
    return STORYBOARD_SHOT_MAX_REF_IMAGES;
}

/** 参考图缩略图网格列数（正方形排列：1→1列，2–4→2列，5–9→3列，更多→4列） */
export function getShotRefImageGridCols(imageCount: number): number {
    if (imageCount <= 1) return 1;
    if (imageCount <= 4) return 2;
    if (imageCount <= 9) return 3;
    return 4;
}

export function getShotImageUrls(shot: Record<string, unknown>): string[] {
    if (shot.image_urls && Array.isArray(shot.image_urls) && shot.image_urls.length > 0) {
        return shot.image_urls as string[];
    }
    if (shot.image_url && typeof shot.image_url === 'string' && shot.image_url.trim()) {
        return [shot.image_url];
    }
    return [];
}

/** 与 image_urls 同序的 OSS 缩略图 URL（画布拾取时写入，展示用） */
export function getShotImageThumbUrls(shot: Record<string, unknown>): string[] {
    const raw = shot.image_thumb_urls;
    if (!Array.isArray(raw)) return [];
    return raw
        .map((u) => (typeof u === 'string' ? u.trim() : ''))
        .filter((u) => u.length > 0);
}

/** 参考图网格展示 URL：优先 image_thumb_urls，否则回退 storedUrl */
export function getShotReferenceDisplayUrl(
    shot: Record<string, unknown>,
    index: number,
    storedUrl: string
): string {
    const thumbs = getShotImageThumbUrls(shot);
    const thumb = thumbs[index];
    if (thumb) return thumb;
    return resolveShotMediaDisplayUrl(storedUrl) || storedUrl;
}

export function reorderShotPairedImageArrays(
    urls: string[],
    thumbs: string[],
    fromIdx: number,
    toIdx: number
): { image_urls: string[]; image_thumb_urls: string[] } {
    const nextUrls = [...urls];
    const nextThumbs = thumbs.length === urls.length ? [...thumbs] : [];
    const [removedUrl] = nextUrls.splice(fromIdx, 1);
    nextUrls.splice(toIdx, 0, removedUrl);
    if (nextThumbs.length === urls.length) {
        const [removedThumb] = nextThumbs.splice(fromIdx, 1);
        nextThumbs.splice(toIdx, 0, removedThumb);
    }
    return { image_urls: nextUrls, image_thumb_urls: nextThumbs };
}

export function filterShotPairedImageArrays(
    urls: string[],
    thumbs: string[],
    removeIndex: number
): { image_urls: string[]; image_thumb_urls: string[] } {
    const nextUrls = urls.filter((_, i) => i !== removeIndex);
    const nextThumbs =
        thumbs.length === urls.length ? thumbs.filter((_, i) => i !== removeIndex) : [];
    return { image_urls: nextUrls, image_thumb_urls: nextThumbs };
}

export function appendShotPairedImageArrays(
    urls: string[],
    thumbs: string[],
    apiUrl: string,
    displayUrl: string | undefined,
    maxRefs: number
): { image_urls: string[]; image_url: string; image_thumb_urls: string[] } {
    const nextUrls = [...urls, apiUrl].slice(0, maxRefs);
    const thumbToAdd = displayUrl?.trim() || apiUrl;
    let nextThumbs = thumbs.length === urls.length ? [...thumbs, thumbToAdd] : [...thumbs];
    if (nextThumbs.length < nextUrls.length) {
        nextThumbs = [...nextThumbs, thumbToAdd];
    } else {
        nextThumbs = nextThumbs.slice(0, nextUrls.length);
    }
    nextThumbs = nextThumbs.slice(0, maxRefs);
    return {
        image_urls: nextUrls,
        image_url: nextUrls[0] || '',
        image_thumb_urls: nextThumbs,
    };
}

export type FinalizeStoryboardVideoResult = {
    playbackUrl: string;
    historyUpdate: Partial<HistoryItem>;
    shotMediaPatch: Record<string, unknown>;
};

/**
 * 分镜表视频生成完成：与 AI 视频节点一致——全局 OSS 时上传 videos/ 并 URL-only；
 * 未开启或上传失败时走本地缓存（blob + _assetId），两条链路字段互不混用。
 */
export async function finalizeStoryboardGeneratedVideo(
    remoteApiVideoUrl: string,
    taskId: string
): Promise<FinalizeStoryboardVideoResult> {
    const remote = String(remoteApiVideoUrl || '').trim();
    if (!remote) {
        throw new Error('[finalizeStoryboardGeneratedVideo] empty remote video url');
    }

    if (isGlobalOssUploadEnabled()) {
        const ossPack = await tryResolveGenResultForGlobalOss([remote], taskId, true);
        if (ossPack) {
            const playbackUrl = pickGenVideoPlaybackUrl(ossPack, remote, null);
            const historyPatch = buildHistoryItemPatchFromGlobalOss(ossPack, { type: 'video' });
            const poster =
                (typeof historyPatch.thumbnailUrl === 'string' && historyPatch.thumbnailUrl) ||
                (typeof historyPatch.videoPosterUrl === 'string' && historyPatch.videoPosterUrl) ||
                undefined;
            return {
                playbackUrl,
                historyUpdate: {
                    ...historyPatch,
                    status: 'completed',
                    progress: 100,
                },
                shotMediaPatch: {
                    video_url: playbackUrl,
                    ...(poster && poster !== playbackUrl ? { video_thumb_url: poster } : {}),
                    _globalOssUrlOnly: true,
                    _ossRemoteUrl: historyPatch._ossRemoteUrl,
                    _ossThumbnailUrl: historyPatch._ossThumbnailUrl,
                    _assetId: undefined,
                },
            };
        }
    }

    try {
        const { downloadUrlToLocal } = await import('./helpers');
        await downloadUrlToLocal(remote, taskId, `storyboard_${taskId}.mp4`);
    } catch (e) {
        console.warn('[finalizeStoryboardGeneratedVideo] downloadUrlToLocal 失败，尝试 assetDownloader:', e);
        await ensureHistoryItemAssetsDownloaded({ url: remote, type: 'video' }, taskId);
    }

    let localBlobUrl: string | null = null;
    try {
        localBlobUrl = await assetStore.getAssetUrl(taskId);
    } catch {
        /* 仍用远程 URL */
    }
    const playbackUrl = pickGenVideoPlaybackUrl(null, remote, localBlobUrl);

    return {
        playbackUrl,
        historyUpdate: {
            url: playbackUrl,
            status: 'completed',
            progress: 100,
            _assetId: taskId,
            ossUploaded: false,
            _globalOssUrlOnly: false,
            _ossRemoteUrl: undefined,
            _ossThumbnailUrl: undefined,
            originalUrl: undefined,
            thumbnailUrl: undefined,
            videoPosterUrl: undefined,
        },
        shotMediaPatch: {
            video_url: playbackUrl,
            _assetId: taskId,
            _globalOssUrlOnly: false,
            _ossRemoteUrl: undefined,
            _ossThumbnailUrl: undefined,
            video_thumb_url: undefined,
        },
    };
}

/**
 * 分镜 Veo 参考图：veo3.1-fast / veo3.1-lite 与 AI 视频节点一致，OSS/HTTP 直链原样传入；
 * 其余 Veo 或本地 blob 走 base64（由调用方 prepareImageAsBase64 完成）。
 */
export async function prepareStoryboardVeoRefImages(
    sourceImages: string[],
    selectedModel: string,
    prepareImageAsBase64: (url: string) => Promise<string>
): Promise<string[]> {
    const isVeoFastOrLite =
        isVeo31FastModel(selectedModel) || isVeo31LiteModel(selectedModel);
    const { isVeoFastHttpImageUrl, normalizeOssPublicHttpUrl } = await import('./globalOssMaterial');

    return Promise.all(
        sourceImages.map(async (raw, index) => {
            const trimmed =
                normalizeOssPublicHttpUrl(String(raw || '').trim()) || String(raw || '').trim();
            if (!trimmed) {
                throw new Error(`参考图 ${index + 1} 为空`);
            }
            if (isVeoFastOrLite && isVeoFastHttpImageUrl(trimmed)) {
                console.log(
                    `[分镜] Veo Fast/Lite 参考图 ${index + 1} 使用 HTTP/OSS URL:`,
                    trimmed.slice(0, 120)
                );
                return trimmed;
            }
            const base64 = await prepareImageAsBase64(trimmed);
            if (!isVeoFastOrLite && !base64.startsWith('data:image/')) {
                throw new Error(`参考图 ${index + 1} 不是有效的 base64 图片`);
            }
            return base64;
        })
    );
}

/** 生成前将 @1/@2 转为「图片1/图片2」（与 useGeneration 绘画/视频节点一致；Grok 系在各自 convert 里转官方格式） */
export function applyStoryboardPromptRefAliases(
    prompt: string,
    refCount: number,
    model?: string
): string {
    if (!prompt || refCount <= 0 || (model && isGrokVideoUiModel(model))) return prompt;
    return prompt.replace(/@(\d+)/g, (match, numStr) => {
        const idx = parseInt(numStr, 10);
        if (!idx || idx > refCount) return match;
        return `图片${idx}`;
    });
}
