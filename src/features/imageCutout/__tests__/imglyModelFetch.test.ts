import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadWithFallback } from '../../../utils/tauriDownloader';
import { assetStore } from '../../../utils/assetStore';
import {
    describeCutoutFailure,
    isImglyModelUrl,
    resetImglyModelFetchForTests,
    withImglyModelFetch,
} from '../imglyModelFetch';

vi.mock('../../../utils/tauriDownloader', () => ({ downloadWithFallback: vi.fn() }));
vi.mock('../../../utils/assetStore', () => ({
    assetStore: {
        init: vi.fn(async () => undefined),
        getAssetBlob: vi.fn(async () => null),
        saveBlobAsset: vi.fn(async () => true),
    },
}));

const MODEL_URL = 'https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/resources.json';

afterEach(() => {
    resetImglyModelFetchForTests();
    vi.clearAllMocks();
    vi.unstubAllGlobals();
});

describe('imgly model fetch', () => {
    it('recognizes the model cdn and ignores other addresses', () => {
        expect(isImglyModelUrl(MODEL_URL)).toBe(true);
        expect(isImglyModelUrl('https://staticimgly.com/@imgly/background-removal-data/1.7.0/dist/abc')).toBe(true);
        expect(isImglyModelUrl('https://example.com/file.png')).toBe(false);
    });

    it('turns a bare fetch failure into a download message', () => {
        expect(describeCutoutFailure(new TypeError('Failed to fetch'), '抠图模型下载失败，请检查网络后重试')).toBe(
            '抠图模型下载失败，请检查网络后重试',
        );
        expect(describeCutoutFailure(new Error('源图片为空'), '智能抠图失败')).toBe('源图片为空');
        expect(
            describeCutoutFailure(
                new Error("Failed to execute 'postMessage' on 'Worker': Non-origin-clean ImageBitmap cannot be transferred"),
                '智能抠图失败',
            ),
        ).toBe('源画面无法交给本地模型处理，请重试');
    });

    it('downloads a model file through the desktop channel and serves it to the cutout engine', async () => {
        const payload = new TextEncoder().encode('{"ok":true}');
        vi.mocked(downloadWithFallback).mockResolvedValue(new Blob([payload], { type: 'application/json' }));
        const native = vi.fn(async () => new Response('nope', { status: 500 }));
        vi.stubGlobal('fetch', native);

        const text = await withImglyModelFetch(async () => {
            const response = await fetch(new URL(MODEL_URL));
            expect(response.ok).toBe(true);
            expect(response.headers.get('content-length')).toBe(String(payload.byteLength));
            return response.text();
        });

        expect(text).toBe('{"ok":true}');
        expect(downloadWithFallback).toHaveBeenCalledOnce();
        expect(native).not.toHaveBeenCalled();
        await fetch('https://example.com/after');
        expect(native).toHaveBeenCalledWith('https://example.com/after');
    });

    it('reuses one download when the same model file is requested together', async () => {
        let release: (blob: Blob) => void = () => {};
        const gate = new Promise<Blob>((resolve) => {
            release = resolve;
        });
        vi.mocked(downloadWithFallback).mockImplementation(() => gate);
        vi.stubGlobal('fetch', vi.fn());

        const pending = withImglyModelFetch(async () => {
            const both = Promise.all([
                fetch(MODEL_URL).then((response) => response.arrayBuffer()),
                fetch(MODEL_URL).then((response) => response.arrayBuffer()),
            ]);
            await vi.waitFor(() => expect(downloadWithFallback).toHaveBeenCalledOnce());
            release(new Blob([new Uint8Array([9, 8, 7])]));
            const [left, right] = await both;
            return [left.byteLength, right.byteLength];
        });

        await expect(pending).resolves.toEqual([3, 3]);
    });

    it('reports a download failure instead of Failed to fetch', async () => {
        vi.mocked(downloadWithFallback).mockRejectedValue(new TypeError('Failed to fetch'));
        vi.stubGlobal('fetch', vi.fn());
        await expect(withImglyModelFetch(() => fetch(MODEL_URL))).rejects.toThrow('抠图模型下载失败，请检查网络后重试');
    });

    it('leaves ordinary image requests on the original fetch', async () => {
        const native = vi.fn(async () => new Response('picture'));
        vi.stubGlobal('fetch', native);
        const text = await withImglyModelFetch(async () => {
            const response = await fetch('https://example.com/photo.png');
            return response.text();
        });
        expect(text).toBe('picture');
        expect(downloadWithFallback).not.toHaveBeenCalled();
        expect(assetStore.getAssetBlob).not.toHaveBeenCalled();
    });
});
