import type { CanvasNode } from '../../types';
import type { LightboxItem } from '../../components/UI/Lightbox';
import { deriveInputImageOssOriginalUrl, isInputImageGlobalOssCanvasNode, isOssPublicHttpUrl, resolveGlobalOssThumbnailToOriginalUrl } from '../../utils/globalOssMaterial';
import { healLightboxOriginal } from './healLightboxOriginal';
import { readShotBreakdownClipWindow } from '../../utils/shotBreakdown';
import { externalLightboxImageUrl } from '../../utils/lightboxExternalImage';

const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
/** Display model only: no IO, no document setters, and no second canvas state. */
export function enrichLightboxItem(item: LightboxItem | null, nodes: CanvasNode[]): LightboxItem | null {
    if (!item) return item;
    if (item.type === 'video') {
        const clipNode = nodes.find(node => node.id === item?.id);
        const clip = readShotBreakdownClipWindow(clipNode?.settings);
        if (clip.active) item = { ...item, clipStartSec: clip.start, clipEndSec: clip.end ?? undefined };
    }
    const matched = nodes.find(node => node.type === 'input-image' &&
        ((item.id && node.id === item.id) || (typeof node.content === 'string' && item.url && node.content === item.url)));
    const settings = (matched?.settings || {}) as Record<string, unknown>;
    if (matched && text(settings.colorAdjustOriginal)) {
        const assetId = text(settings.colorAdjustLocalAssetId);
        return { ...item, id: item.id || matched.id, preferDisplayUrls: assetId ? undefined : true,
            _assetId: assetId || undefined, _globalOssUrlOnly: undefined, _ossRemoteUrl: undefined, originalUrl: item.url };
    }
    const externalOriginal = externalLightboxImageUrl(item);
    if (externalOriginal) return { ...item, url: externalOriginal, originalUrl: externalOriginal,
        preferDisplayUrls: true, _globalOssUrlOnly: undefined, _ossRemoteUrl: undefined };
    const healed = healLightboxOriginal(item, nodes);
    if (healed.resolved) return healed.item;
    if (item.type !== 'image') return item;
    if (matched && isInputImageGlobalOssCanvasNode(matched)) {
        const original = deriveInputImageOssOriginalUrl(matched) ||
            resolveGlobalOssThumbnailToOriginalUrl(item._ossRemoteUrl) || resolveGlobalOssThumbnailToOriginalUrl(item.originalUrl) ||
            resolveGlobalOssThumbnailToOriginalUrl(item.url) || item._ossRemoteUrl || undefined;
        const url = String(item.url || '');
        const safe = url.startsWith('blob:') || url.startsWith('data:') ? url
            : original || (isOssPublicHttpUrl(url) && !/\/thumbnails\//i.test(url) ? url : original);
        return { ...item, id: item.id || matched.id, url: safe, originalUrl: original || item.originalUrl || safe,
            prompt: original || item.prompt, _ossRemoteUrl: original || item._ossRemoteUrl, _globalOssUrlOnly: true,
            title: original ? 'OSS 公网地址' : item.title, _assetId: undefined, preferDisplayUrls: true };
    }
    if (item._assetId || !matched) return item;
    const assetId = text(settings._localCacheAssetId) || text(settings._contentAssetId) || text(settings._assetId) || text(matched._contentAssetId);
    return assetId ? { ...item, id: item.id || matched.id, _assetId: assetId, originalUrl: item.originalUrl || String(item.url || ''), preferDisplayUrls: false } : item;
}
