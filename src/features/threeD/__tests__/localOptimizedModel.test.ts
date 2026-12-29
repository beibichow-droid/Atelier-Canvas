import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { HistoryItem } from '../../../types';
const mocks = vi.hoisted(() => ({ url: vi.fn(), blob: vi.fn() }));
vi.mock('../../../utils/assetStore', () => ({ assetStore: { getAssetUrl: mocks.url, getAssetBlob: mocks.blob } }));
vi.mock('../../../utils/mediaHostingOss', async importOriginal => ({ ...await importOriginal<typeof import('../../../utils/mediaHostingOss')>(), isGlobalOssUploadEnabled: () => false }));
import { buildHistoryThreeDInputDrop, resolveHistoryThreeDInputDrop } from '../threeDInputDrop';
import { buildThreeDDownloadBlob } from '../downloadThreeDModel';
import { openThreeDHistoryPreview } from '../openThreeDHistoryPreview';
import { closeThreeDOverlay, getThreeDOverlayState } from '../threeDOverlayStore';
const item: HistoryItem = { id: 'optimized', type: '3d', status: 'completed', url: '', _assetId: 'local-model', thumbnailUrl: 'data:image/png;base64,AAAA', threeDFormat: 'glb', prompt: '优化模型', modelName: '本地', time: '' };
beforeEach(() => vi.resetAllMocks());
afterEach(() => closeThreeDOverlay());
it('carries a persistent local model identity into Canvas without reading full model bytes for its node cover', async () => {
    const base = buildHistoryThreeDInputDrop(item); expect(base?.settings.threedMeta).toMatchObject({ source_asset_id: 'local-model' }); expect(mocks.blob).not.toHaveBeenCalled();
    mocks.url.mockResolvedValue('blob:fresh-lease'); const drop = await resolveHistoryThreeDInputDrop(item); expect(drop?.content).toBe(item.thumbnailUrl); expect(drop?.settings.threedMeta).toMatchObject({ source_url: 'blob:fresh-lease', source_asset_id: 'local-model' }); expect(mocks.url).toHaveBeenCalledWith('local-model'); expect(mocks.blob).not.toHaveBeenCalled();
});
it('opens a history preview by identity, resolving the full model only in the viewer', () => {
    expect(openThreeDHistoryPreview(item)).toBe(true); const entry = getThreeDOverlayState().entry; expect(entry?.kind).toBe('asset-preview'); if (entry?.kind === 'asset-preview') expect(entry.sourceMeta.source_asset_id).toBe('local-model'); expect(mocks.url).not.toHaveBeenCalled(); expect(mocks.blob).not.toHaveBeenCalled();
});
it('exports exact locally stored GLB bytes and refuses missing identities', async () => {
    const blob = new Blob(['original-glb'], { type: 'model/gltf-binary' }); mocks.blob.mockResolvedValue(blob); await expect(buildThreeDDownloadBlob({ source_asset_id: 'local-model' }, '模型')).resolves.toEqual({ blob, fileName: '模型.glb' });
    mocks.url.mockResolvedValue(null); await expect(resolveHistoryThreeDInputDrop(item)).rejects.toThrow('原始数据不可用'); mocks.blob.mockResolvedValue(null); await expect(buildThreeDDownloadBlob({ source_asset_id: 'local-model' })).rejects.toThrow('原始数据不可用');
});
