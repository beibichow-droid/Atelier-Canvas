import { describe, expect, it, vi } from 'vitest';
import type { CanvasNode } from '../../../../../types';
import {
    colorAdjustSourceFallback, lutSourceFallback, resolveColorAdjustSource, resolveLutSource,
    type InputImageToolOriginalIO,
} from '../toolOriginalSourceResolution';

const node: CanvasNode = { id: 'image', type: 'input-image', content: 'content_ref:original', x: 0, y: 0, width: 200, height: 200 };
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }
function ioFixture() {
    return {
        crop: vi.fn(async () => 'blob:crop-original'),
        lightbox: vi.fn(async () => 'blob:content-original'),
        isContentRef: (value: string) => value.startsWith('content_ref:'),
        recover: vi.fn(async (url: string, _assetId: string) => url),
    } satisfies InputImageToolOriginalIO;
}

describe('input image tool originals', () => {
    it('keeps local tools off browse thumbnails while retaining the two fallback orders', () => {
        const options = { localCacheOriginalUrl: 'blob:local-original', originalContent: 'blob:decoded-original',
            canvasSourceImageUrl: 'https://host/canvas.png', displayContent: 'blob:thumbnail' };
        expect(colorAdjustSourceFallback(node, true, options)).toBe('blob:local-original');
        expect(colorAdjustSourceFallback(node, false, options)).toBe('https://host/canvas.png');
        expect(lutSourceFallback(node, true, options)).toBe('blob:local-original');
        expect(lutSourceFallback(node, false, options)).toBe('blob:decoded-original');
        expect(colorAdjustSourceFallback(node, true, { displayContent: 'blob:thumbnail' })).toBe('');
        expect(lutSourceFallback(node, true, {})).toBe('');
    });

    it('color adjustment resolves a content-ref original while LUT uses its saved original', async () => {
        const io = ioFixture();
        expect(await resolveColorAdjustSource(node, { colorAdjustOriginalSetting: 'blob:saved' }, () => true, io)).toBe('blob:content-original');
        expect(await resolveLutSource(node, { lutColorOriginalSetting: ' blob:lut ', colorAdjustOriginalSetting: 'blob:color' }, '', () => true, io)).toBe('blob:lut');
        expect(io.crop).not.toHaveBeenCalled();
        expect(io.lightbox).toHaveBeenCalledTimes(1);
    });

    it('does not recover a source after the first await loses its session', async () => {
        const io = ioFixture(), crop = deferred<string>(); let active = true;
        io.crop.mockImplementation(() => crop.promise);
        const pending = resolveColorAdjustSource(node, { localCacheAssetId: 'asset' }, () => active, io);
        active = false; crop.resolve('blob:old');
        expect(await pending).toBeNull();
        expect(io.recover).not.toHaveBeenCalled();
    });

    it.each(['color', 'lut'] as const)('rejects a %s recovery that finishes after source replacement or close', async tool => {
        const io = ioFixture(), recovered = deferred<string>(); let active = true;
        io.recover.mockImplementation(() => recovered.promise);
        const options = { localCacheAssetId: 'asset', lutColorOriginalSetting: 'blob:old' };
        const pending = tool === 'color'
            ? resolveColorAdjustSource(node, options, () => active, io)
            : resolveLutSource(node, options, '', () => active, io);
        await vi.waitFor(() => expect(io.recover).toHaveBeenCalled());
        active = false; recovered.resolve('blob:late-original');
        expect(await pending).toBeNull();
    });

    it('keeps LUT baked-image protection and falls back when no source can be resolved', async () => {
        const io = ioFixture(); io.crop.mockResolvedValue('');
        expect(await resolveLutSource(node, { hasLutColorBaked: true }, 'blob:saved-original', () => true, io)).toBe('blob:saved-original');
        expect(io.lightbox).not.toHaveBeenCalled();
        expect(await resolveLutSource(node, {}, '', () => true, io)).toBe('blob:content-original');
    });

    it('does not revoke or clone borrowed settings, crop, and recovered URLs', async () => {
        const revoke = vi.spyOn(URL, 'revokeObjectURL'), create = vi.spyOn(URL, 'createObjectURL');
        try {
            const io = ioFixture();
            expect(await resolveColorAdjustSource(node, { localCacheAssetId: 'asset' }, () => true, io)).toBe('blob:crop-original');
            expect(await resolveLutSource(node, { lutColorOriginalSetting: 'blob:shared', localCacheAssetId: 'asset' }, '', () => true, io)).toBe('blob:shared');
            expect(revoke).not.toHaveBeenCalled(); expect(create).not.toHaveBeenCalled();
        } finally { revoke.mockRestore(); create.mockRestore(); }
    });

    it('passes failures to the hook so it can keep its synchronous fallback and finish loading', async () => {
        const io = ioFixture(); io.crop.mockRejectedValue(new Error('offline'));
        await expect(resolveColorAdjustSource(node, {}, () => true, io)).rejects.toThrow('offline');
        await expect(resolveLutSource(node, {}, '', () => true, io)).rejects.toThrow('offline');
    });
});
