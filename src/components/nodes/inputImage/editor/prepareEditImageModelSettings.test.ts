import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { saveModelSettings } from '../../../../utils/modelSettingsMemory';
import { prepareEditImageModelSettings, prepareEraserModelSettings } from './prepareEditImageModelSettings';

beforeEach(() => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
});
afterEach(() => vi.unstubAllGlobals());
it('restores defaults without mutating unrelated node settings', () => {
    saveModelSettings('nano-banana-2', { aspectRatio: '16:9', resolution: '2K' });
    const current = Object.freeze({ ratio: '1:1', prompt: 'keep', custom: 42 });
    expect(prepareEditImageModelSettings('nano-banana-2', current)).toMatchObject({ ratio: '16:9', resolution: '2K', prompt: 'keep', custom: 42 });
    expect(current.ratio).toBe('1:1');
});
it('eraser initialization restores ratio memory but manual selection keeps the current ratio', () => {
    saveModelSettings('nano-banana-2', { aspectRatio: '16:9', resolution: '2K' });
    expect(prepareEraserModelSettings('nano-banana-2', { ratio: '1:1' }, false).ratio).toBe('16:9');
    expect(prepareEraserModelSettings('nano-banana-2', { ratio: '1:1' }, true).ratio).toBe('1:1');
});
it('eraser restores its platform field while preserving the input object', () => {
    saveModelSettings('nano-banana-2', { platformGroup: 'fixture-group' });
    const current = Object.freeze({ platformGroup: 'original', prompt: 'keep' });
    const settings = prepareEraserModelSettings('nano-banana-2', current, true);
    expect(settings.eraserPlatformGroup).toBe('fixture-group'); expect(settings).not.toHaveProperty('platformGroup');
    expect(current.platformGroup).toBe('original'); expect(settings.prompt).toBe('keep');
});
it.each(['gpt-image-2', 'gpt-image-2-fal', 'gpt-image-2.5-sunburst-fal', 'gpt-image-2.5-flare-fal'])('%s drops stale aspect metadata before normalizing the current ratio', id => {
    const settings = prepareEraserModelSettings(id, { ratio: '16:9', gptImage2AspectRatio: '1:1', custom: 7 }, true);
    expect(settings.gptImage2AspectRatio).toBe('16:9'); expect(settings.custom).toBe(7);
});
it('Muse rejects unsupported ratios and invalid batch sizes while retaining custom fields', () => {
    expect(prepareEditImageModelSettings('muse-image-fal', { ratio: 'invalid', batchSize: -5, custom: 7 }))
        .toMatchObject({ ratio: 'Auto', batchSize: 1, batchCount: 1, custom: 7 });
});
it('MAI Image 2.5 Pro Fal rejects unsupported ratios and clamps Fal batch', () => {
    expect(prepareEditImageModelSettings('mai-image-2.5-pro-fal', { ratio: '21:9', batchSize: 9, custom: 7 }))
        .toMatchObject({ ratio: 'Auto', batchSize: 4, batchCount: 4, custom: 7 });
});
it('Grok Imagine Fal keeps official Imagine ratios and clamps Fal batch without quality', () => {
    expect(prepareEditImageModelSettings('grok-imagine-image-fal', {
        ratio: '21:9',
        batchSize: 9,
        grokImageQuality: 'high',
        custom: 7,
    })).toMatchObject({
        ratio: 'Auto',
        batchSize: 4,
        batchCount: 4,
        grokImageQuality: 'high',
        custom: 7,
    });
    expect(prepareEditImageModelSettings('grok-imagine-image-quality-fal', {
        ratio: '16:9',
        batchSize: 2,
        custom: 3,
    })).toMatchObject({
        ratio: '16:9',
        batchSize: 2,
        batchCount: 2,
        custom: 3,
    });
});
it('Grok Imagine 2.0 Fal keeps official 2.0 quality and clamps Fal batch', () => {
    expect(prepareEditImageModelSettings('grok-imagine-image-2.0-fal', {
        ratio: '21:9',
        batchSize: 9,
        grokImageQuality: 'high',
        custom: 7,
    })).toMatchObject({
        ratio: 'Auto',
        batchSize: 4,
        batchCount: 4,
        grokImageQuality: 'medium',
        custom: 7,
    });
});
it('Seedream 5.0 Lite Fal keeps 5.0 ratios and clamps Fal batch / resolution', () => {
    expect(prepareEditImageModelSettings('seedream-5.0-lite-fal', { ratio: '4:5', batchSize: 9, resolution: '4K', custom: 7 }))
        .toMatchObject({ ratio: 'Auto', batchSize: 4, batchCount: 4, resolution: '2K', custom: 7 });
});
it('Seedream 5.0 Pro Fal keeps official Pro ratios and clamps Fal batch / resolution', () => {
    expect(prepareEditImageModelSettings('seedream-5.0-pro-fal', { ratio: '4:5', batchSize: 9, resolution: '3K', custom: 7 }))
        .toMatchObject({ ratio: 'Auto', batchSize: 4, batchCount: 4, resolution: '2K', custom: 7 });
});
it('Seedream 5.0 Pro US Fal uses the same canvas controls as Pro Fal', () => {
    expect(prepareEditImageModelSettings('seedream-5.0-pro-us-fal', { ratio: '4:5', batchSize: 9, resolution: '3K', custom: 7 }))
        .toMatchObject({ ratio: 'Auto', batchSize: 4, batchCount: 4, resolution: '2K', custom: 7 });
});
it('Seedream 5.5 Fal keeps 5.5 ratios and clamps Fal batch / resolution', () => {
    expect(prepareEditImageModelSettings('seedream-5.5-fal', { ratio: '4:5', batchSize: 9, resolution: '4K', custom: 7 }))
        .toMatchObject({ ratio: 'Auto', batchSize: 4, batchCount: 4, resolution: '2K', custom: 7 });
});
