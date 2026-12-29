import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const { transfer, save, read } = vi.hoisted(() => ({ transfer: vi.fn(), save: vi.fn(), read: vi.fn() }));
vi.mock('../../../services/downloadModelBytes', () => ({ downloadModelBytes: transfer }));
vi.mock('../../../utils/assetStore', () => ({ assetStore: { init: vi.fn(), getAssetBlob: read, saveBlobAsset: save } }));
vi.mock('../../../utils/canvasStorageMode', () => ({ isCanvasLocalCacheMode: () => false }));
beforeEach(() => { vi.resetModules(); vi.clearAllMocks(); read.mockResolvedValue(null); });
afterEach(() => vi.unstubAllGlobals());

it('retries another source after failure, caches only complete bytes, and clears download UI', async () => {
    transfer.mockRejectedValueOnce(new Error('source unavailable')).mockImplementationOnce(async (_url, _signal, report) => {
        report(2, 3); report(3, 3); return new Uint8Array([1, 2, 3]);
    });
    const { loadDepthModelBytes } = await import('../loadDepthModel');
    const { modelDownloadSnapshot } = await import('../../../services/modelDownloadProgress');
    await expect(loadDepthModelBytes('wasm')).resolves.toEqual(new Uint8Array([1, 2, 3]));
    expect(transfer).toHaveBeenCalledTimes(2); expect(save).toHaveBeenCalledOnce();
    expect(modelDownloadSnapshot()).toEqual([]);
    await loadDepthModelBytes('wasm');
    expect(transfer).toHaveBeenCalledTimes(2);
});

it('stop download aborts the actual transfer, skips fallback sources and does not save partial data', async () => {
    const { modelDownloadSnapshot } = await import('../../../services/modelDownloadProgress');
    transfer.mockImplementationOnce(async (_url, signal: AbortSignal) => {
        modelDownloadSnapshot()[0].cancel?.();
        signal.throwIfAborted();
    });
    const { loadDepthModelBytes } = await import('../loadDepthModel');
    await expect(loadDepthModelBytes('wasm')).rejects.toMatchObject({ cancelled: true });
    expect(transfer).toHaveBeenCalledOnce(); expect(save).not.toHaveBeenCalled();
    expect(modelDownloadSnapshot()).toEqual([]);
});
