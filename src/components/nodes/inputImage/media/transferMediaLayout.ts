import type { CanvasNode, HistoryItem } from '../../../../types';
import { calcInputImageNodeDisplaySize } from '../../../../utils/imageOptimizer';

export function historyMediaSize(settings: Record<string, unknown>, item: HistoryItem) {
    const match = String(settings.imageSize || '').trim().match(/^(\d+)\s*[×xX]\s*(\d+)$/);
    const width = match ? Number(match[1]) : Number(item.width), height = match ? Number(match[2]) : Number(item.height);
    return Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0 ? { width, height } : undefined;
}
/** Geometry ownership is separate from media identity: dragging/resizing is not a replacement. */
export function transferMediaLayout(node: CanvasNode, original: CanvasNode, size?: { width: number; height: number }): Partial<CanvasNode> {
    const mayFit = node.width === original.width && node.height === original.height;
    const fit = mayFit && size ? calcInputImageNodeDisplaySize(size.width, size.height) : undefined;
    return { ...(fit ? { width: fit.width, height: fit.height } : {}),
        settings: { hasCustomSize: mayFit ? undefined : node.settings?.hasCustomSize,
            ...(size ? { imageSize: `${size.width}×${size.height}` } : {}) } };
}
