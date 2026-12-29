import type { LightboxItem } from '../../components/UI/Lightbox';
import { externalLightboxImageUrl } from '../../utils/lightboxExternalImage';
import { isHistoryBackupFolderOssUrl } from '../../utils/historyOssBackup';
import {
    hasOssServerThumbProcess, isHistoryLightboxOssOnlyMode,
    isLikelyImageDisplayUrl, isLikelyVideoDisplayUrl, isOssListCoverObjectUrl, isOssPublicHttpUrl,
    toHistoryOssBareOriginalUrl, resolveHistoryLightboxOssOriginalUrl,
} from '../../utils/globalOssMaterial';

export const wantsOssOriginal = (item: LightboxItem) =>
    !externalLightboxImageUrl(item) && !!(item._globalOssUrlOnly || item.ossUploaded || isHistoryLightboxOssOnlyMode({ ...item, id: item.id || '', url: item.url || '' }));
/** One acceptance policy for display, async recovery and history writeback. A video poster is never a movie. */
export function acceptLightboxOriginal(raw: unknown, type: LightboxItem['type']): raw is string {
    if (typeof raw !== 'string' || !raw.trim()) return false;
    const bare = toHistoryOssBareOriginalUrl(raw) || raw;
    if (!isOssPublicHttpUrl(bare) || isOssListCoverObjectUrl(bare) || isHistoryBackupFolderOssUrl(bare)) return false;
    if (hasOssServerThumbProcess(raw) && hasOssServerThumbProcess(bare)) return false;
    return type !== 'video' || ((isLikelyVideoDisplayUrl(bare) || /\/videos\//i.test(bare)) && !isLikelyImageDisplayUrl(bare));
}
export function pickLightboxOriginal(item: LightboxItem, candidates: unknown[]) {
    return candidates.map(raw => typeof raw === 'string' ? toHistoryOssBareOriginalUrl(raw) || raw : '')
        .find(raw => acceptLightboxOriginal(raw, item.type)) || '';
}
/** Keep the existing complete-distinct or shared-composite MJ readiness rule. */
export function hasReadyLightboxOriginal(item: LightboxItem) {
    const bare = (raw: unknown) => typeof raw === 'string' && acceptLightboxOriginal(raw, item.type) && !hasOssServerThumbProcess(raw);
    const slots = item.mjImages?.map(url => bare(url) ? url : '') || [];
    if (slots.length > 1) {
        return (slots.every(Boolean) && new Set(slots).size === slots.length) || new Set(slots.filter(Boolean)).size === 1;
    }
    return bare(item._ossRemoteUrl) || bare(item.originalUrl) || bare(resolveHistoryLightboxOssOriginalUrl(item));
}

/** Whether the currently viewed slot already has an acceptable displayable original. */
export function hasDisplayableLightboxOriginal(item: LightboxItem): boolean {
    const bare = (raw: unknown) =>
        typeof raw === 'string' && acceptLightboxOriginal(raw, item.type) && !hasOssServerThumbProcess(raw);
    if (Array.isArray(item.mjImages) && item.mjImages.length > 1) {
        const idx = Math.max(0, Math.min(Number(item.selectedMjImageIndex ?? 0), item.mjImages.length - 1));
        if (bare(item.mjImages[idx])) return true;
        // Align with Lightbox.tsx scalar-slot proof when a single slot's scalar fields match.
        return Boolean(
            bare(item._ossRemoteUrl) &&
            item._ossRemoteUrl === item.originalUrl &&
            item._ossRemoteUrl === item.url,
        );
    }
    if (hasReadyLightboxOriginal(item)) return true;
    if (bare(item.url)) return true;
    if (item.type === 'video') {
        const candidates = [item._ossRemoteUrl, item.originalUrl, item.url];
        if (
            candidates.some((u) => {
                const s = String(u || '').trim();
                return (
                    /^https?:\/\//i.test(s) &&
                    !isOssPublicHttpUrl(s) &&
                    !isOssListCoverObjectUrl(s) &&
                    !isLikelyImageDisplayUrl(s)
                );
            })
        ) {
            return true;
        }
    }
    return false;
}

/**
 * When an open OSS-backed item only has a thumbnails/ list cover while its images/videos original
 * is still uploading or recovering asynchronously, keep Lightbox in pending preview mode rather
 * than letting Lightbox reject the thumbnail URL and flash "[Lightbox] 加载失败".
 */
export function markPendingOssLightboxIfNeeded(
    item: LightboxItem | null,
    open: boolean,
): LightboxItem | null {
    if (!open || !item) return item;
    if (
        item.status === 'failed' ||
        item.url === 'pending-oss://failed' ||
        item._ossLightboxPending
    ) {
        return item;
    }
    if (!wantsOssOriginal(item) || hasDisplayableLightboxOriginal(item)) {
        return item;
    }
    const coverUrl =
        item.thumbnailUrl ||
        item._ossThumbnailUrl ||
        (typeof item.url === 'string' && isOssListCoverObjectUrl(item.url) ? item.url : undefined);
    return {
        ...item,
        ...(coverUrl && !item.thumbnailUrl ? { thumbnailUrl: coverUrl } : {}),
        _ossLightboxPending: true,
    };
}
