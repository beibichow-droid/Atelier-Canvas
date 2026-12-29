import type { CanvasNode, HistoryItem } from '../../types';
import type { MediaDrop, MediaSendRequest, MediaSendServices } from './mediaSendTypes';

/** Resolve each selected image independently: one failed history slot must not discard other requested URLs. */
export async function prepareMediaSend(
    request: MediaSendRequest, nodes: () => CanvasNode[], services: MediaSendServices, current: () => boolean,
): Promise<{ drops: MediaDrop[]; failed: number }> {
    if (request.historyItems?.length) {
        const drops: Array<MediaDrop | null> = await Promise.all(request.historyItems.map(async item => {
            if (!current()) return null;
            try {
                const drop = await services.history(item, nodes());
                if (!current()) return null;
                return drop ? { ...drop, history: item } : null;
            } catch (error) {
                if (current()) services.report(error);
                return null;
            }
        }));
        return { drops: drops.filter((drop): drop is MediaDrop => !!drop), failed: drops.filter(drop => !drop).length };
    }
    const drops = await Promise.all(request.urls.map(async url => {
        if (!current()) return null;
        if (request.history) {
            const index = request.history.mjImages?.indexOf(url) ?? -1;
            const item: HistoryItem = index >= 0 ? { ...request.history, url, selectedMjImageIndex: index }
                : request.urls.length === 1 ? request.history : { ...request.history, url };
            try {
                const drop = await services.history(item, nodes());
                if (!current()) return null;
                if (drop) return drop;
            } catch (error) { if (current()) services.report(error); }
        }
        if (!current()) return null;
        try {
            const drop = await services.url(url, { assetId: request.assetId, sourceNode: request.sourceNode }, current);
            return current() ? drop : null;
        } catch (error) { if (current()) services.report(error); return null; }
    }));
    return { drops: drops.filter((drop): drop is MediaDrop => !!drop), failed: drops.filter(drop => !drop).length };
}
