import type { HistoryItem } from '../../types';

export function historyPanelClientToWorld(
    clientX: number,
    clientY: number,
    rect: { left: number; top: number } | null | undefined,
    view: { x: number; y: number; zoom: number },
): { worldX: number; worldY: number } {
    const zoom = view.zoom || 1;
    return {
        worldX: rect ? (clientX - rect.left - view.x) / zoom : 0,
        worldY: rect ? (clientY - rect.top - view.y) / zoom : 0,
    };
}

/** Card-side resolved fields win for cover/url; keep the stored row id and asset fallback. */
export function mergeHistoryPanelContextItem(fresh: HistoryItem, item: HistoryItem): HistoryItem {
    return {
        ...fresh,
        ...item,
        id: fresh.id,
        _assetId: item._assetId || fresh._assetId || fresh.id,
        thumbnailUrl: item.thumbnailUrl || fresh.thumbnailUrl,
        url: item.url || fresh.url,
    };
}
