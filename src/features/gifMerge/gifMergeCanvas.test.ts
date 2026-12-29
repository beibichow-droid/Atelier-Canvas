import { expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../types';
vi.mock('../../utils/historyLocalAssetResolve', async original => ({
    ...await original<typeof import('../../utils/historyLocalAssetResolve')>(),
    ensureLocalPreviewDisplayUrl: async () => 'asset://localhost/thumbnails/merged.png',
    readLocalPreviewThumbnailAsUrl: async () => 'asset://localhost/thumbnails/merged.png',
    historyItemHasLocalOriginalAsset: async () => true,
    pickHistoryPrimaryAssetId: (item: HistoryItem) => item._assetId,
    readLocalOriginalAssetBlob: async () => null,
    probeLocalOriginalImageDimensions: async () => null,
}));
vi.mock('../../utils/canvasStorageMode', async original => ({ ...await original<typeof import('../../utils/canvasStorageMode')>(), isCanvasLocalCacheMode: () => true }));
import { resolveHistoryItemForInputImageCanvas } from '../../utils/inputImageCanvasDrop';
import { parseGifMergeDraft } from './gifMerge';

it('sends the stored GIF through the shared Canvas resolver with animation enabled and the original asset separated from its thumbnail', async () => {
    const draft = parseGifMergeDraft('{"format":"gif"}'), item: HistoryItem = { id: 'gif-result', type: 'image', status: 'completed', url: '', _assetId: 'gif-original', thumbnailUrl: 'asset://localhost/thumbnails/merged.png', width: 64, height: 64, gifMerge: { draft } };
    const drop = await resolveHistoryItemForInputImageCanvas(item);
    expect(drop?.content).toBe('asset://localhost/thumbnails/merged.png'); expect(drop?.settings).toMatchObject({ animatedImage: true, _assetId: 'gif-original' });
    const sheet = await resolveHistoryItemForInputImageCanvas({ ...item, gifMerge: { draft: { ...draft, format: 'sheet' } } }); expect(sheet?.settings.animatedImage).not.toBe(true);
});
