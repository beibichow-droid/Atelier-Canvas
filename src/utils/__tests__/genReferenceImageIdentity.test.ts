import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../types';

const f = vi.hoisted(() => ({ download: vi.fn(), local: vi.fn(), source: vi.fn(), history: vi.fn() }));
vi.mock('../tauriDownloader', () => ({ downloadWithFallback: f.download }));
vi.mock('../historyLocalAssetResolve', () => ({ readLocalOriginalAssetBlob: f.local }));
vi.mock('../yieldToMain', () => ({ yieldToMain: async () => {} }));
vi.mock('../helpers', async original => ({ ...await original<typeof import('../helpers')>(),
    getAssetIdForDisplayBlobUrl: () => null, getFullBlobForDisplayUrl: async () => null,
    recoverDeadBlobUrl: async () => null,
}));
vi.mock('../genNodeOutputUrl', async original => ({ ...await original<typeof import('../genNodeOutputUrl')>(),
    resolveSourceNodeOssOriginalUrlForGenApi: f.source,
}));
vi.mock('../globalOssMaterial', async original => ({ ...await original<typeof import('../globalOssMaterial')>(),
    findHistoryItemForAssetOrId: f.history,
}));
import { resolveOriginalImageBlobForGenApi, resolveSeedanceMaterialsForApi } from '../agentAliyunOssMedia';

const current = 'https://bucket.oss-cn-beijing.aliyuncs.com/canvas-materials/images/final.png';
const unrelated = { id: 'original-sketch', type: 'input-image' } as CanvasNode;
const source = { id: 'final-character', type: 'gen-image' } as CanvasNode;
const finalBlob = new Blob([new Uint8Array(60_000).fill(1)], { type: 'image/png' });
const wrongBlob = new Blob([new Uint8Array(60_000).fill(2)], { type: 'image/png' });

beforeEach(() => { vi.clearAllMocks(); f.local.mockResolvedValue(wrongBlob);
    f.download.mockResolvedValue(finalBlob); f.source.mockImplementation(n => n === unrelated ? current : null);
    f.history.mockReturnValue(null); });
afterEach(() => vi.unstubAllGlobals());

describe('generation references keep the displayed image identity', () => {
    it('reads the requested gallery asset even if a previous selection is cached', async () => {
        f.local.mockImplementation(async id => id === 'gallery-selected' ? finalBlob : wrongBlob);
        const gallery = { ...source, settings: { generationVersions: [{ id: 'previous' }, { id: 'gallery-selected' }] } };
        const result = await resolveOriginalImageBlobForGenApi('local-asset://gallery-selected', {
            assetIdHints: ['previous'], sourceNode: gallery,
        });
        expect(result).toBe(finalBlob);
        expect(f.local.mock.calls.map(([id]) => id)).toEqual(['gallery-selected']);
    });
    it('does not send a sibling when the selected local gallery original is missing', async () => {
        f.local.mockImplementation(async id => id === 'gallery-missing' ? null : wrongBlob);
        const gallery = { ...source, settings: { _assetId: 'previous', generationVersions: [{ id: 'previous' }, { id: 'gallery-missing' }] } };
        await expect(resolveOriginalImageBlobForGenApi('local-asset://gallery-missing', {
            assetIdHints: ['previous'], sourceNode: gallery,
        })).rejects.toThrow();
        expect(f.local.mock.calls.every(([id]) => id === 'gallery-missing')).toBe(true);
    });
    it('refreshes a connected Seedance material from the current output before resolving its URL', async () => {
        const connected = 'https://assets.example/final.png';
        const node = {id:'final-character',type:'gen-image',content:connected,settings:{generatedImages:[{fullUrl:connected,thumbUrl:connected}]}} as CanvasNode;
        const result = await resolveSeedanceMaterialsForApi([{id:'seedance-conn-final-character-0',type:'image',name:'图片1',url:'https://old.example/sketch.png'}],
            {nodes:[node],targetNodeId:'video',connections:[],useOss:false});
        expect(result[0].url).toBe(connected);
    });
    it('downloads the explicit original URL instead of an unrelated cached asset hint', async () => {
        const result = await resolveOriginalImageBlobForGenApi(current, { assetId: 'stale-sketch', sourceNode: source, nodes: [unrelated, source] });
        expect(result).toBe(finalBlob);
        expect(f.download).toHaveBeenCalledWith(current, 120000);
        expect(f.local).not.toHaveBeenCalled();
    });
    it('does not silently substitute a local sketch when the final URL fails', async () => {
        f.download.mockRejectedValue(new Error('HTTP 404'));
        await expect(resolveOriginalImageBlobForGenApi(current, { assetId: 'stale-sketch', sourceNode: source })).rejects.toThrow('HTTP 404');
        expect(f.local).not.toHaveBeenCalled();
    });
    it('does not search unrelated canvas nodes when a displayed blob is unavailable', async () => {
        vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('dead blob')));
        f.local.mockResolvedValue(null);
        await expect(resolveOriginalImageBlobForGenApi('blob:http://localhost/missing-final', { sourceNode: source, nodes: [unrelated, source] })).rejects.toThrow('无法从本地缓存恢复');
        expect(f.source.mock.calls.every(([node]) => node === source)).toBe(true);
        expect(f.download).not.toHaveBeenCalled();
    });
});
