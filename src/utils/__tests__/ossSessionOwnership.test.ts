import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('../globalOssMaterial', () => ({ isOssPublicHttpUrl: (url: string) => url.startsWith('https://'),
    isHostedMediaOriginalImageUrl: () => true, normalizeOssPublicHttpUrl: (url: string) => url }));
vi.mock('../canvasStorageMode', () => ({ isCanvasLocalCacheMode: () => false, isCanvasOssDisplayMode: () => true }));
vi.mock('../historyOssBackup', () => ({ isHistoryOssPublicUrlKnownMissing: () => false, isHistoryOssNotFoundError: () => false,
    markHistoryOssPublicUrlMissing: () => {} }));
vi.mock('../assetStore', () => ({ assetStore: { getAssetBlobByRemoteUrl: async () => null } }));
import { clearTauriDownloadSessionCache } from '../tauriDownloader';
import { resolveOssPublicUrlForDisplay, releaseOssDisplayUrl, acquireOssSessionBlobRef,
    clearOssUrlLocalMemoryCache, getOssSessionCacheAudit } from '../ossUrlLocalCache';

describe('OSS 临时及共享 URL 所有权', () => {
    const source = 'https://bucket/images/original.png';
    const force = () => resolveOssPublicUrlForDisplay(source, { forceNetwork: true, skipPersist: true });
    beforeEach(() => {
        clearOssUrlLocalMemoryCache(); clearTauriDownloadSessionCache();
        const nativeFetch = globalThis.fetch;
        // 只拦截虚构的远端原图，blob: 仍由运行时实际读取，能检验是否过早撤销。
        vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => String(input).startsWith('https://bucket/')
            ? Promise.resolve(new Response(new Blob(['原图字节'], { type: 'image/png' })))
            : nativeFetch(input, init));
    });
    afterEach(() => { clearOssUrlLocalMemoryCache(); vi.restoreAllMocks(); });
    it('同一原图串行五十次借用后 URL 引用回到基线', async () => {
        const create = vi.spyOn(URL, 'createObjectURL'), revoke = vi.spyOn(URL, 'revokeObjectURL');
        for (let i = 0; i < 50; i++) {
            const url = await force();
            try { expect(await (await fetch(url!)).text()).toBe('原图字节'); }
            finally { releaseOssDisplayUrl(url); }
        }
        expect(getOssSessionCacheAudit().refCountSum).toBe(0);
        expect(getOssSessionCacheAudit().entries).toBe(1);
        expect(revoke).toHaveBeenCalledTimes(create.mock.calls.length);
    });
    it('并发二十次替换仍可按各自 URL 释放旧条目', async () => {
        const urls = await Promise.all(Array.from({ length: 20 }, force));
        expect(urls.every(url => url?.startsWith('blob:'))).toBe(true);
        expect(getOssSessionCacheAudit().entries).toBe(20);
        expect(getOssSessionCacheAudit().bytes).toBe(new Blob(['原图字节']).size * 20);
        for (const url of urls.slice().reverse()) {
            expect(await (await fetch(url!)).text()).toBe('原图字节');
            releaseOssDisplayUrl(url);
        }
        expect(getOssSessionCacheAudit()).toMatchObject({ entries: 1, pinnedEntries: 0, refCountSum: 0 });
    });
    it('被替换的共享 URL 只在最后一个消费者释放后回收', async () => {
        const first = await force(); acquireOssSessionBlobRef(first);
        const second = await force();
        releaseOssDisplayUrl(first);
        expect(await (await fetch(first!)).text()).toBe('原图字节');
        releaseOssDisplayUrl(first);
        await expect(fetch(first!)).rejects.toThrow();
        expect(await (await fetch(second!)).text()).toBe('原图字节');
        releaseOssDisplayUrl(second);
    });
    it('复用同一在途下载的每个消费者都持有自己的引用', async () => {
        const [a, b] = await Promise.all([1, 2].map(() => resolveOssPublicUrlForDisplay(source, { skipPersist: true })));
        expect(a).toBe(b);
        expect(getOssSessionCacheAudit().refCountSum).toBe(2);
        releaseOssDisplayUrl(a);
        expect(await (await fetch(b!)).text()).toBe('原图字节');
        releaseOssDisplayUrl(b);
    });
    it('统一清理包含被替换的条目', async () => {
        const a = await force(), b = await force();
        expect(clearOssUrlLocalMemoryCache().entries).toBe(2);
        await expect(fetch(a!)).rejects.toThrow(); await expect(fetch(b!)).rejects.toThrow();
        expect(getOssSessionCacheAudit().entries).toBe(0);
    });
    it('缓存探活期间同源替换仍保留正在取得的旧引用', async () => {
        const first = await force();
        const pending = resolveOssPublicUrlForDisplay(source, { skipPersist: true });
        releaseOssDisplayUrl(first);
        const replacement = await force();
        const shared = await pending;
        expect(await (await fetch(shared!)).text()).toBe('原图字节');
        releaseOssDisplayUrl(shared); releaseOssDisplayUrl(replacement);
        expect(getOssSessionCacheAudit()).toMatchObject({ entries: 1, refCountSum: 0 });
    });
});
