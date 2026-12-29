import { notifyCompactLightboxClosed } from '../../utils/compactGenVersions';
import { toastError } from '../../utils/toastStore';
import type { MediaSendServices } from './mediaSendTypes';

/** Storage resolvers remain lazy. Shared cache entries belong to the asset store, not this UI lifetime. */
export const browserMediaSendServices: MediaSendServices = {
    async history(item, nodes) {
        const { resolveHistoryItemForInputImageCanvas } = await import('../../utils/inputImageCanvasDrop');
        return resolveHistoryItemForInputImageCanvas(item, nodes);
    },
    async url(url, options, current) {
        const { resolveUrlForInputImageCanvas } = await import('../../utils/inputImageCanvasDrop');
        if (!current()) return null;
        const drop = await resolveUrlForInputImageCanvas(url, options);
        if (!current() || drop) return current() ? drop : null;
        if (!url.startsWith('blob:')) return resolveUrlForInputImageCanvas(url, { assetId: options.assetId });
        const { getFullBlobForDisplayUrl } = await import('../../utils/helpers');
        if (!current()) return null;
        const full = await getFullBlobForDisplayUrl(url);
        if (!current()) return null;
        const blob = full ?? await fetch(url).then(response => response.ok ? response.blob() : null);
        if (!blob || !current()) return null;
        const { assetStore } = await import('../../utils/assetStore');
        if (!current()) return null;
        const assetId = `sendToCanvas_${Date.now()}_${Math.random().toString(36).slice(2)}`;
        const saved = await assetStore.saveBlobAsset(assetId, blob, url);
        if (!saved || !current()) return null;
        const restored = await assetStore.getAssetUrl(assetId);
        return current() ? resolveUrlForInputImageCanvas(restored || url, { assetId }) : null;
    },
    notifyClosed: () => notifyCompactLightboxClosed(),
    report: error => console.error('[MediaSend]', error),
    error: message => { toastError(message); },
};
