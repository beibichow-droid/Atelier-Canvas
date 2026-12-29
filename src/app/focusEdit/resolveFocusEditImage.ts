import type { CanvasNode } from '../../types';
import { getCompactRefCanvasPickPrimaryUrl } from '../../utils/compactRefCanvasPick';
import { resolveImageUrlForDisplay, getFullBlobForDisplayUrl } from '../../utils/helpers';
import { isTauriAssetProtocolUrl } from '../../utils/canvasStorageMode';

/** 沿用原 App 的媒体物化路径，不在本模块提交节点或触发识别。 */
export async function resolveFocusEditImage(src: CanvasNode, targetId: string): Promise<string | null> {
    let primary = getCompactRefCanvasPickPrimaryUrl(src, targetId);
    if (!primary || primary.startsWith('canvas-node:')) return null;
    if (primary.startsWith('content_ref:')) primary = await resolveImageUrlForDisplay(primary);
    const st = (src.settings as Record<string, unknown> | undefined) ?? {};
    const assetId = (typeof st._contentAssetId === 'string' ? st._contentAssetId : '')
        || (typeof st._localCacheAssetId === 'string' ? st._localCacheAssetId : '') || src._contentAssetId || '';
    const relPath = (src as CanvasNode & { _compactOriginalRelPath?: string | null })._compactOriginalRelPath ?? null;
    if (primary.startsWith('blob:') || primary.startsWith('content_ref:') || isTauriAssetProtocolUrl(primary)) {
        const blob = await getFullBlobForDisplayUrl(primary, assetId || null, relPath);
        if (blob) primary = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
        });
    }
    return primary;
}
