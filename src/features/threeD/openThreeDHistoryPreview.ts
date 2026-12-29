import type { HistoryItem } from '../../types';
import { detectFormat } from './threeDModel';
import { makeEntryFromMeta, openThreeDOverlay } from './threeDOverlayStore';

export function openThreeDHistoryPreview(item: HistoryItem): boolean {
    const sourceUrl = String(item.url || item.originalUrl || '').trim();
    const thumb = String(item._ossThumbnailUrl || item.thumbnailUrl || '').trim();
    if (!sourceUrl && !thumb && !item._assetId) return false;
    const entry = makeEntryFromMeta({
        sourceKind: 'world-object',
        sourceMeta: {
            asset_source: 'generated',
            imported_asset_kind: 'object',
            source_url: sourceUrl || undefined,
            source_asset_id: item._assetId,
            source_format: item.threeDFormat || (sourceUrl ? detectFormat(sourceUrl) : undefined) || (sourceUrl ? 'glb' : undefined),
            lod_assets: item.threeDFiles?.map((file) => ({
                format: file.format,
                level: file.fileName || file.format,
                url: file.url,
            })),
            rendered_image_url: thumb || undefined,
            src_thumbnail_url: thumb || undefined,
            display_name: item.prompt || item.modelName || '3D',
        },
        sourceNodeId: item.sourceNodeId || item.id,
        title: item.prompt || item.modelName || '3D',
    });
    if (!entry) return false;
    openThreeDOverlay(entry);
    return true;
}
