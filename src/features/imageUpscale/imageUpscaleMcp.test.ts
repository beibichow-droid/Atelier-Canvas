import { describe, expect, it } from 'vitest';
import { assertSafeUpscaleOutputPath, resolveMcpUpscaleOptions } from './imageUpscaleMcp';
import { UPSCALE_PRESETS } from './imageUpscale';

describe('imageUpscaleMcp', () => {
    it('resolves all three presets and injects photorealistic trait hint when prompt is omitted', () => {
        const natural = resolveMcpUpscaleOptions({ preset: 'natural_repair', scale: '4MP' });
        expect(natural.creativity).toBe(UPSCALE_PRESETS[0].creativity);
        expect(natural.similarity).toBe(UPSCALE_PRESETS[0].similarity);
        expect(natural.structure).toBe(UPSCALE_PRESETS[0].structure);
        expect(natural.scale).toBe('4MP');

        const detail = resolveMcpUpscaleOptions({ preset: 'detail_enhance', model: 'klein9b' }, 'Demo Subject, rimless glasses');
        expect(detail.creativity).toBe(UPSCALE_PRESETS[1].creativity);
        expect(detail.similarity).toBe(UPSCALE_PRESETS[1].similarity);
        expect(detail.structure).toBe(UPSCALE_PRESETS[1].structure);
        expect(detail.prompt).toContain('Ultra-photorealistic');
        expect(detail.prompt).toContain('Demo Subject');

        const creative = resolveMcpUpscaleOptions({
            preset: 'creative_reshape',
            prompt: 'Custom crisp skin pores',
            seed: 42,
            tile: 1024,
        });
        expect(creative.creativity).toBe(UPSCALE_PRESETS[2].creativity);
        expect(creative.prompt).toBe('Custom crisp skin pores');
        expect(creative.seed).toBe(42);
        expect(creative.seedLocked).toBe(true);
        expect(creative.tile).toBe(1024);
    });

    it('rejects relative paths and explicit readonly source directory outputs', () => {
        const readonlyRoots = ['C:\\ReadonlySource', 'C:/ReadonlySource'];
        expect(() => assertSafeUpscaleOutputPath('relative/out.png', readonlyRoots)).toThrow(/绝对路径/);
        expect(() => assertSafeUpscaleOutputPath('C:\\ReadonlySource\\raw\\test.png', readonlyRoots)).toThrow(/forbidden_readonly_path/);
        expect(() => assertSafeUpscaleOutputPath('c:/readonlysource/sub/out.png', readonlyRoots)).toThrow(/forbidden_readonly_path/);
        expect(assertSafeUpscaleOutputPath('C:\\Media\\AtelierExports\\out_upscaled.png', readonlyRoots)).toBe(
            'C:\\Media\\AtelierExports\\out_upscaled.png',
        );
    });
});
