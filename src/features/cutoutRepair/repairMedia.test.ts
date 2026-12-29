import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('../../services/oneClickLayerSplitRuntime', () => ({ transparentizeLayer: vi.fn() }));
vi.mock('../../services/layerSplitApi', () => ({ storeLayerSplitBlobs: vi.fn() }));
vi.mock('../../hooks/useGeneration/helpers', () => ({ getBlobFromUrl: vi.fn(async () => new Blob(['PNG'])) }));
import { transparentizeLayer } from '../../services/oneClickLayerSplitRuntime';
import { ensureRepairTransparency } from './repairMedia';

function canvas(transparent: boolean) {
    const data = new Uint8ClampedArray([255,255,255,255, 0,0,0,255, 240,205,100,255, 50,160,220,255, 0,0,0,transparent ? 0 : 255]);
    return { width: 5, height: 1, getContext: () => ({ getImageData: () => ({ data }), drawImage: vi.fn() }),
        toBlob: (cb: (blob: Blob) => void) => cb(new Blob(['PNG'])) } as unknown as HTMLCanvasElement;
}
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.clearAllMocks(); });
describe('shared layer split transparency', () => {
    it('keeps native color and alpha paired, including interior colors, without segmenting again', async () => {
        const image = canvas(true), before = image.getContext('2d')!.getImageData(0,0,5,1).data.slice();
        expect(await ensureRepairTransparency(image)).toBe(image);
        expect(image.getContext('2d')!.getImageData(0,0,5,1).data).toEqual(before);
        expect(transparentizeLayer).not.toHaveBeenCalled();
    });
    it.each([true, false])('uses the existing subject cutout for opaque output and validates its alpha: %s', async success => {
        const output = canvas(success), close = vi.fn(), revoke = vi.spyOn(URL, 'revokeObjectURL');
        vi.stubGlobal('document', { createElement: () => output });
        vi.stubGlobal('createImageBitmap', async () => ({ width: 5, height: 1, close }));
        vi.mocked(transparentizeLayer).mockResolvedValueOnce(new Blob(['cutout']));
        const result = ensureRepairTransparency(canvas(false));
        if (success) expect(await result).toBe(output);
        else await expect(result).rejects.toThrow('未得到可用的透明图层');
        expect(transparentizeLayer).toHaveBeenCalledWith(expect.any(Blob), 'subject');
        expect(close).toHaveBeenCalled(); expect(revoke).toHaveBeenCalled();
    });
});
