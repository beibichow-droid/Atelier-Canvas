import type { CanvasNode, HistoryItem } from '../../types';
import type { LightboxItem } from '../../components/UI/Lightbox';
import {
    applyCanvasOssRemoteHealToHistoryItem, healHistoryMjImagesFromStoredThumbs,
    findCanvasNodeOssOriginalForHistoryItem, resolveHistoryLightboxOssOriginalUrl,
    normalizeOssPublicHttpUrl, toHistoryOssBareOriginalUrl,
} from '../../utils/globalOssMaterial';
import { acceptLightboxOriginal, pickLightboxOriginal, wantsOssOriginal } from './lightboxOriginalPolicy';

/** Source priority: explicit compact main result > this history result > matching canvas recovery. */
export function healLightboxOriginal(item: LightboxItem, nodes: CanvasNode[], restoreStoredThumbs = false) {
    if (!wantsOssOriginal(item)) return { item, resolved: false };
    const hi = item as HistoryItem;
    const direct = hi.preferDisplayUrls ? pickLightboxOriginal(hi, [hi._ossRemoteUrl, hi.originalUrl, hi.url]) : '';
    if (direct) {
        const url = toHistoryOssBareOriginalUrl(direct) || normalizeOssPublicHttpUrl(direct) || direct;
        return { resolved: true, item: { ...hi, url, originalUrl: url, _ossRemoteUrl: url, _globalOssUrlOnly: true, _assetId: undefined, preferDisplayUrls: true } };
    }
    const healed = applyCanvasOssRemoteHealToHistoryItem(restoreStoredThumbs ? healHistoryMjImagesFromStoredThumbs(hi) : hi, nodes);
    const own = pickLightboxOriginal(hi, [hi._ossRemoteUrl, hi.originalUrl, resolveHistoryLightboxOssOriginalUrl(hi)]);
    const recovered = pickLightboxOriginal(hi, [resolveHistoryLightboxOssOriginalUrl(healed), findCanvasNodeOssOriginalForHistoryItem(healed, nodes)]);
    const url = toHistoryOssBareOriginalUrl(own || recovered) || own || recovered;
    if (!url) return { item: healed, resolved: false };
    const slots = healed.mjImages && healed.mjImages.length > 1 && healed.mjImages.every(u => acceptLightboxOriginal(u, hi.type)) ? healed.mjImages : undefined;
    return { resolved: true, item: { ...healed, url, originalUrl: url, _ossRemoteUrl: url,
        ...(slots ? { mjImages: slots } : {}), _globalOssUrlOnly: true, _assetId: undefined, preferDisplayUrls: true } };
}
