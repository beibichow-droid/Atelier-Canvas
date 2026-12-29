import type { CanvasNode, HistoryItem } from '../../types';
import type { LightboxItem } from '../../components/UI/Lightbox';
import type { Point } from '../assetDrop/assetDropTypes';
import type { MediaSendRequest } from './mediaSendTypes';

/** Capture invocation intent before IO/closing the preview. Chat passes null, never the ambient preview. */
export function captureMediaSendRequest(urls: string[], item: LightboxItem | null, nodes: CanvasNode[], world: Point): MediaSendRequest {
    const history = item && 'status' in item && 'modelName' in item ? { ...item } as HistoryItem : null;
    const anchor = !history && item?.id ? nodes.find(node => node.id === item.id) : undefined;
    return { urls: urls.filter(url => typeof url === 'string' && !!url.trim()).map(url => url.trim()), world: { ...world },
        history, assetId: item?._assetId,
        sourceNode: anchor?.type === 'gen-image' || anchor?.type === 'gen-video' ? anchor : undefined };
}

/** Batch-manage / library send: one history item per canvas node, frozen at click. */
export function captureHistoryItemsSendRequest(items: HistoryItem[], world: Point): MediaSendRequest {
    const historyItems = items.filter(item => item && String(item.id || '').trim()).map(item => ({ ...item }));
    return {
        urls: historyItems.map(item => String(item.id)),
        world: { ...world },
        history: null,
        historyItems,
    };
}
