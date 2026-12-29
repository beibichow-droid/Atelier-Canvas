import { describe, expect, it, vi } from 'vitest';
import { createMaterialPreviewCache, type PreviewCandidates } from './previewCache';

const a = { path: 'a' }, b = { path: 'b' };
const preview = (primary = 'blob:one', fallback: string | null = 'https://fallback') => ({ primary, fallback });
function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: Error) => void;
    const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
    return { promise, resolve, reject };
}
function setup() {
    const ports = { load: vi.fn(async (_asset: { path: string }): Promise<PreviewCandidates> => preview()),
        isInvalid: vi.fn(async (_path: string, _url: string) => false), protect: vi.fn(), release: vi.fn() };
    return { ports, cache: createMaterialPreviewCache(ports) };
}

describe('material sidebar preview ownership', () => {
    it('deduplicates concurrent reads and returns cached URL with remote fallback', async () => {
        const { cache, ports } = setup();
        const first = cache.get(a), second = cache.get(a);
        expect(second).toBe(first);
        expect(await first).toBe('blob:one');
        expect(await cache.get(a)).toBe('blob:one');
        expect(ports.load).toHaveBeenCalledTimes(1);
        expect(ports.protect).toHaveBeenCalledExactlyOnceWith('blob:one');
        expect(cache.getFallback(a.path)).toBe('https://fallback');
    });
    it('releases cached blobs once and forgets fallbacks', async () => {
        const { cache, ports } = setup(); await cache.get(a);
        cache.clear(a.path); cache.clear(a.path); cache.clearAll();
        expect(ports.release).toHaveBeenCalledExactlyOnceWith('blob:one');
        expect(cache.getFallback(a.path)).toBeNull();
    });
    it('does not revoke or protect borrowed remote/data URLs', async () => {
        const { cache, ports } = setup();
        for (const url of ['https://remote', 'data:image/png;base64,a']) {
            ports.load.mockResolvedValueOnce(preview(url)); await cache.get(a); cache.clearAll();
        }
        expect(ports.release).not.toHaveBeenCalled(); expect(ports.protect).not.toHaveBeenCalled();
    });
    for (const operation of ['clear', 'clearAll', 'dispose'] as const) {
        it(`${operation} invalidates late reads and releases their owned blobs`, async () => {
            const { cache, ports } = setup(), late = deferred<PreviewCandidates>();
            ports.load.mockReturnValueOnce(late.promise);
            const request = cache.get(a); await Promise.resolve();
            cache[operation](a.path); late.resolve(preview());
            expect(await request).toBeNull(); expect(cache.getFallback(a.path)).toBeNull();
            expect(ports.release).toHaveBeenCalledExactlyOnceWith('blob:one');
            expect(ports.protect).not.toHaveBeenCalled();
        });
    }
    it('clear before a scheduled read avoids IO altogether', async () => {
        const { cache, ports } = setup(); const request = cache.get(a); cache.clearAll();
        expect(await request).toBeNull(); expect(ports.load).not.toHaveBeenCalled();
    });
    it('old completion cannot evict a reopened request for the same path', async () => {
        const { cache, ports } = setup(), old = deferred<PreviewCandidates>(), next = deferred<PreviewCandidates>();
        ports.load.mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise);
        const first = cache.get(a); await Promise.resolve(); cache.clearAll();
        const second = cache.get(a); await Promise.resolve(); old.resolve(preview('blob:old'));
        expect(await first).toBeNull(); expect(cache.get(a)).toBe(second);
        next.resolve(preview('blob:new')); expect(await second).toBe('blob:new');
        expect(ports.release).toHaveBeenCalledExactlyOnceWith('blob:old');
    });
    it('dispose/activate supports StrictMode without reviving old requests', async () => {
        const { cache, ports } = setup(), old = deferred<PreviewCandidates>();
        ports.load.mockReturnValueOnce(old.promise);
        const first = cache.get(a); await Promise.resolve(); cache.dispose();
        expect(await cache.get(a)).toBeNull(); cache.activate();
        expect(await cache.get(a)).toBe('blob:one'); old.resolve(preview('blob:old'));
        expect(await first).toBeNull(); expect(await cache.get(a)).toBe('blob:one');
    });
    it('clearing one path keeps other requests alive', async () => {
        const { cache, ports } = setup();
        ports.load.mockImplementation(async asset => preview(`blob:${asset.path}`));
        const one = cache.get(a), two = cache.get(b); cache.clear(a.path);
        expect(await one).toBeNull(); expect(await two).toBe('blob:b');
    });
    it('invalid cached preview is released and replaced with the new fallback', async () => {
        const { cache, ports } = setup(); await cache.get(a);
        ports.isInvalid.mockResolvedValueOnce(true); ports.load.mockResolvedValueOnce(preview('blob:two', null));
        expect(await cache.get(a)).toBe('blob:two'); expect(cache.getFallback(a.path)).toBeNull();
        expect(ports.release).toHaveBeenCalledExactlyOnceWith('blob:one');
    });
    it('clear during async validation never returns a revoked cached URL', async () => {
        const { cache, ports } = setup(), validation = deferred<boolean>(); await cache.get(a);
        ports.isInvalid.mockReturnValueOnce(validation.promise);
        const request = cache.get(a); await Promise.resolve(); cache.clearAll(); validation.resolve(false);
        expect(await request).toBeNull(); expect(ports.load).toHaveBeenCalledTimes(1);
    });
    it('load errors propagate and allow a retry', async () => {
        const { cache, ports } = setup(); ports.load.mockRejectedValueOnce(new Error('read failure'));
        await expect(cache.get(a)).rejects.toThrow('read failure');
        expect(await cache.get(a)).toBe('blob:one');
    });
    it('validation errors allow a retry without discarding a still-owned entry', async () => {
        const { cache, ports } = setup(); await cache.get(a);
        ports.isInvalid.mockRejectedValueOnce(new Error('stat failure'));
        await expect(cache.get(a)).rejects.toThrow('stat failure');
        expect(await cache.get(a)).toBe('blob:one'); expect(ports.release).not.toHaveBeenCalled();
    });
    it('empty resolutions are not cached', async () => {
        const { cache, ports } = setup(); ports.load.mockResolvedValueOnce({ primary: null, fallback: null });
        expect(await cache.get(a)).toBeNull(); expect(await cache.get(a)).toBe('blob:one');
    });
});
