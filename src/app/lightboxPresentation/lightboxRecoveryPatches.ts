import type { HistoryItem } from '../../types';
import type { LightboxItem } from '../../components/UI/Lightbox';
import { isOssListCoverObjectUrl, isOssPublicHttpUrl, resolveHistoryLightboxOssOriginalUrl } from '../../utils/globalOssMaterial';
import { pickLightboxOriginal } from './lightboxOriginalPolicy';
import type { LightboxResolution } from './lightboxRecoveryTypes';

export function recoveryFallback(item: LightboxItem) {
    return pickLightboxOriginal(item, [resolveHistoryLightboxOssOriginalUrl(item), ...(item.mjImages || [])]);
}
export function normalizeLightboxResolution(result: LightboxResolution | null, item: LightboxItem): LightboxResolution | null {
    if (!result) return null;
    const url = pickLightboxOriginal(item, [result.url]);
    if (!url) return null;
    return { url, item: { ...result.item, _ossRemoteUrl: pickLightboxOriginal(item, [result.item._ossRemoteUrl, url]) } };
}
export function recoveredLightbox(previous: LightboxItem, result: LightboxResolution | null): LightboxItem {
    const fallback = result?.url || recoveryFallback(previous);
    if (!fallback) return { ...previous, url: 'pending-oss://failed', originalUrl: '', _globalOssUrlOnly: true, _ossLightboxPending: false };
    return { ...result?.item, ...previous, url: fallback, originalUrl: fallback,
        _ossRemoteUrl: result?.item._ossRemoteUrl || (result ? fallback : previous._ossRemoteUrl || fallback),
        ...(result?.item.mjImages && result.item.mjImages.length > 1 ? { mjImages: result.item.mjImages } : {}),
        _globalOssUrlOnly: true, _ossLightboxPending: false, _assetId: undefined, preferDisplayUrls: true };
}
export function patchRecoveredHistory(previous: HistoryItem[], id: string, result: LightboxResolution): HistoryItem[] {
    return previous.map(h => String(h.id) !== id ? h : {
        ...h, _ossRemoteUrl: result.item._ossRemoteUrl || result.url, originalUrl: result.url,
        url: h.url && isOssPublicHttpUrl(h.url) && isOssListCoverObjectUrl(h.url) ? h.url
            : h._ossThumbnailUrl || h.thumbnailUrl || h.url || result.item.url || result.url,
        _ossThumbnailUrl: result.item._ossThumbnailUrl || h._ossThumbnailUrl,
        thumbnailUrl: (h.thumbnailUrl && isOssPublicHttpUrl(h.thumbnailUrl) ? h.thumbnailUrl : result.item.thumbnailUrl) || h.thumbnailUrl,
        ...(result.item.mjImages && result.item.mjImages.length > 1 ? { mjImages: result.item.mjImages } : {}),
        _globalOssUrlOnly: true, ossUploaded: true, sourceNodeId: h.sourceNodeId || result.item.sourceNodeId,
    });
}
export function patchPresentedHistory(previous: HistoryItem[], item: LightboxItem): HistoryItem[] {
    const id = String(item.id || '').trim(), remote = pickLightboxOriginal(item, [item._ossRemoteUrl]);
    if (!item._globalOssUrlOnly || !id || !remote) return previous;
    const current = previous.find(h => String(h.id) === id);
    if (!current || current._ossRemoteUrl === remote) return previous;
    return previous.map(h => String(h.id) === id ? { ...h, _ossRemoteUrl: remote, originalUrl: remote, _globalOssUrlOnly: true, ossUploaded: true } : h);
}
