import { beforeEach, describe, expect, it, vi } from 'vitest';
const f = vi.hoisted(() => ({ list: vi.fn(), download: vi.fn(), remember: vi.fn() }));
vi.mock('@tauri-apps/api/core', () => ({ invoke: f.list }));
vi.mock('../mediaHostingOss', () => ({
    loadMediaHostingOssConfig: () => ({ bucket: 'test', endpoint: 'z0' }),
    getMediaHostingProvider: () => 'qiniu', normalizeQiniuRegion: (v: string) => v,
    getMaterialRootPrefix: () => 'canvas-materials/',
    buildMediaHostingOssPublicUrl: (_cfg: unknown, key: string) => `https://assets.example/${key}`,
}));
vi.mock('../globalOssUploadDedup', () => ({ rememberGlobalOssUploadForFile: f.remember }));
vi.mock('../tauriDownloader', () => ({ downloadWithFallback: f.download }));
import { recoverOssThumbnailOriginal } from '../recoverOssThumbnailOriginal';

const display = 'https://assets.example/canvas-materials/thumbnails/1794363000283-thumb-random-task_0-list.jpg';
const key = 'canvas-materials/images/1794363000282-original-random-task_0.png';
beforeEach(() => { vi.clearAllMocks(); f.download.mockResolvedValue(new Blob(['image'], {type:'image/png'}));
    f.remember.mockResolvedValue(undefined); f.list.mockResolvedValue({ complete: true, items: [{ key, size: 5000000 }] }); });
describe('recover a thumbnail only from its actual matching original', () => {
    it('uses the uniquely listed generation id, including different upload random strings and milliseconds', async () => {
        const result = await recoverOssThumbnailOriginal(display);
        expect(result?.url).toBe(`https://assets.example/${key}`);
        expect(f.list.mock.calls[0][1].args.prefix).toBe('canvas-materials/images/1794363000');
        expect(f.remember.mock.calls[0][1]).toEqual({ remoteUrl: result?.url, displayUrl: display, mediaType: 'image' });
    });
    it('does not invent an original URL for an absent or ambiguous object', async () => {
        for (const items of [[], [{key,size:1},{key:key.replace('original','other'),size:2}]]) {
            f.list.mockResolvedValue({complete:true,items});
            expect(await recoverOssThumbnailOriginal(display)).toBeNull();
        }
        expect(f.download).not.toHaveBeenCalled(); expect(f.remember).not.toHaveBeenCalled();
    });
    it('ignores unrelated objects in the same upload time range', async () => {
        f.list.mockResolvedValue({complete:true,items:[{key:key.replace('random-task','different-task'),size:1}]});
        expect(await recoverOssThumbnailOriginal(display)).toBeNull();
    });
    it('does not inspect another storage account or accept an incomplete listing', async () => {
        expect(await recoverOssThumbnailOriginal(display.replace('assets.example','other.example'))).toBeNull();
        expect(f.list).not.toHaveBeenCalled();
        f.list.mockResolvedValue({complete:false,items:[{key,size:1}]});
        expect(await recoverOssThumbnailOriginal(display)).toBeNull(); expect(f.remember).not.toHaveBeenCalled();
    });
});
