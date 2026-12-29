import { beforeEach, describe, expect, it, vi } from 'vitest';
const native = vi.hoisted(() => ({ enabled: false, image: vi.fn(), fetch: vi.fn() }));
vi.mock('../../utils/tauriBinaryIpc', () => ({ fetchRemoteImageAsBlob: native.image }));
vi.mock('../../utils/tauriProxy', () => ({ isTauriEnvironment: () => native.enabled, fetchWithTauriProxy: native.fetch }));
import { fetchTerrainResource, gaodeSatelliteUrl, resetTerrainSatelliteRouteForTests, terrainResourceKind } from './proceduralTerrainNetwork';
const elevation = 'https://elevation-tiles-prod.s3.dualstack.us-east-1.amazonaws.com/terrarium/8/209/111.png';

describe('地形地图资源桥接', () => {
    beforeEach(() => { native.enabled = false; native.image.mockReset(); native.fetch.mockReset(); resetTerrainSatelliteRouteForTests(); });
    it('只开放公开地图图片与有限的手动地名查询', () => {
        expect(terrainResourceKind(elevation)).toBe('image');
        expect(terrainResourceKind('https://photon.komoot.io/api/?q=深圳&limit=6')).toBe('json');
        for (const url of ['http://127.0.0.1/key', 'https://server.arcgisonline.com.evil.invalid/tile/1/2/3', elevation + '?token=secret', elevation.replace('https://', 'https://user:pass@'), 'https://photon.komoot.io/api/?q=Shenzhen&limit=1000']) expect(terrainResourceKind(url)).toBeNull();
    });
    it('桌面高程图片走现有二进制下载，不转换像素或经文本代理', async () => {
        native.enabled = true; const bytes = new Uint8Array([137, 80, 78, 71, 13, 10]), blob = new Blob([bytes]);
        native.image.mockResolvedValue(blob);
        const result = await fetchTerrainResource(elevation, new AbortController().signal);
        expect(new Uint8Array(await result.arrayBuffer())).toEqual(bytes); expect(native.image).toHaveBeenCalledWith(elevation); expect(native.fetch).not.toHaveBeenCalled();
    });
    it('Esri 卫星瓦片被拒绝时改用同索引的卫星图，避免引擎报一张都没加载', async () => {
        native.enabled = true;
        const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/12/1786/3344';
        const blob = new Blob([new Uint8Array([255, 216, 255, 219])]);
        native.image.mockImplementation(async (url: string) => { if (url.includes('arcgisonline')) throw new Error('403'); return blob; });
        await expect(fetchTerrainResource(esri, new AbortController().signal)).resolves.toBe(blob);
        expect(native.image.mock.calls.map(call => call[0])).toContain(gaodeSatelliteUrl(esri));
    });
    it('Esri 卫星瓦片可用时不改道', async () => {
        native.enabled = true;
        const esri = 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/12/1786/3344';
        const blob = new Blob([new Uint8Array(128)]);
        native.image.mockResolvedValue(blob);
        await expect(fetchTerrainResource(esri, new AbortController().signal)).resolves.toBe(blob);
        expect(native.image.mock.calls.every(call => String(call[0]).includes('arcgisonline'))).toBe(true);
    });
    it('网络失败明确返回错误，取消请求不等待原生下载完成', async () => {
        native.fetch.mockResolvedValue(new Response('Denied', { status: 403 }));
        await expect(fetchTerrainResource(elevation, new AbortController().signal)).rejects.toThrow('403');
        native.enabled = true; native.image.mockReturnValue(new Promise(() => {}));
        const controller = new AbortController(), pending = fetchTerrainResource(elevation, controller.signal); controller.abort();
        await expect(pending).rejects.toThrow();
    });
});
