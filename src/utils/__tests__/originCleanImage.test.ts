import { afterEach, describe, expect, it, vi } from 'vitest';
import { downloadWithFallback } from '../tauriDownloader';
import {
    describeLocalInferenceFailure,
    isNonOriginCleanImageError,
    isRemoteHttpUrl,
    loadOriginCleanVideoObjectUrl,
} from '../originCleanImage';

vi.mock('../tauriDownloader', () => ({ downloadWithFallback: vi.fn() }));

afterEach(() => {
    vi.clearAllMocks();
});

describe('originCleanImage', () => {
    it('maps the worker ImageBitmap transfer error', () => {
        const err = new Error(
            "Failed to execute 'postMessage' on 'Worker': Non-origin-clean ImageBitmap cannot be transferred",
        );
        expect(isNonOriginCleanImageError(err)).toBe(true);
        expect(describeLocalInferenceFailure(err, '深度提取失败')).toBe('源画面无法交给本地模型处理，请重试');
    });

    it('keeps a real source error', () => {
        expect(describeLocalInferenceFailure(new Error('源图片为空'), '深度提取失败')).toBe('源图片为空');
    });

    it('only downloads public http videos', () => {
        expect(isRemoteHttpUrl('https://cdn.example.com/a.mp4')).toBe(true);
        expect(isRemoteHttpUrl('blob:http://localhost/abc')).toBe(false);
        expect(isRemoteHttpUrl('https://asset.localhost/C:/cache/a.mp4')).toBe(false);
    });

    it('turns a remote video into a local object url', async () => {
        vi.mocked(downloadWithFallback).mockResolvedValue(new Blob([new Uint8Array([1, 2, 3])], { type: 'video/mp4' }));
        const create = vi.fn(() => 'blob:video');
        const original = URL.createObjectURL;
        URL.createObjectURL = create as typeof URL.createObjectURL;
        try {
            const local = await loadOriginCleanVideoObjectUrl('https://cdn.example.com/cat.mp4');
            expect(local.url).toBe('blob:video');
            expect(typeof local.revoke).toBe('function');
            expect(downloadWithFallback).toHaveBeenCalledOnce();
            const skipped = await loadOriginCleanVideoObjectUrl('blob:http://localhost/already');
            expect(skipped).toEqual({ url: 'blob:http://localhost/already', revoke: null });
        } finally {
            URL.createObjectURL = original;
        }
    });
});
