import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode, Connection } from '../../types';
import { localCacheManager } from '../../hooks/useCacheDirectory';
import { assetStore } from '../assetStore';
import { readLocalOriginalAssetBlob } from '../historyLocalAssetResolve';
import { mergeReferenceImageUrlsForGeneration } from '../../hooks/useGeneration/generationRequestSupport';
import { buildCompactGenResultSelectionPatch } from '../compactGenVersions';
import { resolveReferenceStripSyncDisplayUrl } from '../connectedReferenceStripUtils';
import { getGenImageVideoOutputUrlAndAssetId, resolveRefImagesFromUpstreamOss } from '../genNodeOutputUrl';
import * as ossMaterial from '../globalOssMaterial';
import * as hosting from '../mediaHostingOss';
import { prepareAssetForModel } from '../modelAssetTransport/prepareAssetForModel';

const bucket = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials';
const target = { id: 'target', type: 'gen-image' } as CanvasNode;
const edges = [{ from: 'gallery', to: target.id }] as Connection[];
afterEach(() => vi.restoreAllMocks());

describe('gallery selection on an existing generation connection', () => {
    it.each(['oss', 'local', 'embedded'] as const)('sends the selected original in %s mode, including after switching back', mode => {
        vi.spyOn(hosting, 'isGlobalOssUploadEnabled').mockReturnValue(mode === 'oss');
        const entries = ['one', 'two'].map((id, index) => {
            const assetId = mode === 'embedded' ? undefined : id;
            const originalUrl = mode === 'oss' ? `${bucket}/images/${id}.png` : `data:image/png;base64,${index ? 'Qg==' : 'QQ=='}`;
            const thumbnailUrl = mode === 'oss' ? `${bucket}/thumbnails/shared.webp` : `http://asset.localhost/D%3A%5Ccache%5Cthumbnails%5Cpreview_${id}.webp`;
            return { id, assetId, originalUrl, thumbnailUrl, content: thumbnailUrl, mediaType: 'image', globalOssUrlOnly: mode === 'oss' };
        });
        if (mode === 'oss') {
            const resolve = ossMaterial.resolveGlobalOssThumbnailToOriginalUrl;
            vi.spyOn(ossMaterial, 'resolveGlobalOssThumbnailToOriginalUrl')
                .mockImplementation(url => url === entries[0].thumbnailUrl ? entries[0].originalUrl : resolve(url));
        }
        let source = { id: 'gallery', type: 'gen-image', width: 320, height: 320, settings: {
            compactImageWidget: true, generationVersions: entries, activeGenerationVersionIndex: 0,
        } } as CanvasNode;
        for (const index of [1, 0]) {
            source = { ...source, ...buildCompactGenResultSelectionPatch(source, index) };
            const entry = entries[index];
            const output = getGenImageVideoOutputUrlAndAssetId(source)!;
            const fixedRef = 'https://example.test/tabletop.png';
            const downstream = { ...target, settings: { inputImageOrder: [fixedRef, entries[0].originalUrl] } };
            const refs = mergeReferenceImageUrlsForGeneration(downstream, () => [output.url, fixedRef]);
            expect(resolveReferenceStripSyncDisplayUrl(output.url, source)).toBe(entry.thumbnailUrl);
            expect(refs).toEqual([fixedRef, mode === 'local' ? `local-asset://${entry.assetId}` : entry.originalUrl]);
            if (mode === 'oss') {
                expect(resolveRefImagesFromUpstreamOss([source.content!], target.id, [source, target], edges)).toEqual([entry.originalUrl]);
            }
        }
    });

    it('selects the second visible result from an older gallery with duplicate stored results', () => {
        const [one, two] = ['one', 'two'].map(assetId => ({ id: assetId, assetId, content: 'blob:' + assetId, mediaType: 'image' }));
        const source = { id: 'gallery', type: 'gen-image', settings: {
            generationVersions: [one, one, two], activeGenerationVersionIndex: 0, compactImageWidget: true,
        } } as CanvasNode;
        const selected = { ...source, ...buildCompactGenResultSelectionPatch(source, 1) };
        expect(getGenImageVideoOutputUrlAndAssetId(selected)?.url).toBe('local-asset://two');
    });

    it('keeps an explicit original URL when a previous result is still on disk', async () => {
        vi.spyOn(localCacheManager, 'getAssetSourcePath').mockResolvedValue('C:/cache/one.png');
        const url = `${bucket}/images/two.png`;
        const prepared = await prepareAssetForModel({ modelId: 'nano-banana', purpose: 'image-reference',
            requestedTransportMode: 'direct-file', assetRef: url, assetId: 'one' });
        expect(prepared).toMatchObject({ type: 'url', url });
    });

    it('reads the exact local result from IndexedDB when only its sibling is in the disk manifest', async () => {
        const first = 'compact_gen_table_one';
        const second = 'compact_gen_table_two';
        const firstBlob = new Blob([new Uint8Array(600_000).fill(1)], { type: 'image/png' });
        const secondBlob = new Blob([new Uint8Array(500_000).fill(2)], { type: 'image/png' });
        vi.spyOn(localCacheManager, 'ensureRestored').mockResolvedValue(true);
        vi.spyOn(localCacheManager, 'isAvailable').mockReturnValue(true);
        vi.spyOn(localCacheManager, 'hasAsset').mockImplementation(id => id === first);
        vi.spyOn(localCacheManager, 'getCachedAssetIds').mockReturnValue([first]);
        vi.spyOn(localCacheManager, 'getAssetManifestMeta').mockImplementation(id => id === first
            ? { fileName: 'images/' + first + '.png', size: firstBlob.size, mimeType: firstBlob.type }
            : null);
        vi.spyOn(localCacheManager, 'readAsset').mockResolvedValue({ blob: firstBlob, mimeType: firstBlob.type });
        vi.spyOn(assetStore, 'init').mockResolvedValue(undefined);
        vi.spyOn(assetStore, 'getAssetBlob').mockImplementation(async id => id === second ? secondBlob : null);
        const blob = await readLocalOriginalAssetBlob(second, undefined, { allowPreviewFallback: false, exactAssetId: true });
        expect(blob).toBe(secondBlob);
    });
});
