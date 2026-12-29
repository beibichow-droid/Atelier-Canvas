import { describe, expect, it } from 'vitest';
import {
    alphaCutoff,
    applyPreset,
    clampParam,
    CUTOUT_DEFAULTS,
    defringe,
    erodeAlpha,
    ensureCutoutSourceBlob,
    formatProgress,
    imageMimeFromBytes,
    getCutoutWorkerConfig,
    loadSettings,
    matchPreset,
    progressPercent,
    refineEdges,
} from '../cutoutCore';

describe('cutoutCore', () => {
    it('applies presets and forces refine on', () => {
        const next = applyPreset({ ...CUTOUT_DEFAULTS, enabled: false }, '人像');
        expect(next.enabled).toBe(true);
        expect(next.erodeRadius).toBe(0);
        expect(next.defringePasses).toBe(4);
        expect(matchPreset(next)).toBe('portrait');
    });

    it('clamps invalid params back to defaults', () => {
        expect(clampParam('abc', 'defringePasses')).toBe(CUTOUT_DEFAULTS.defringePasses);
        expect(clampParam(99, 'erodeRadius')).toBe(4);
        expect(clampParam(-3, 'alphaCutoff')).toBe(0);
    });

    it('splits enabled into worker edgeRefine', () => {
        expect(getCutoutWorkerConfig({ ...CUTOUT_DEFAULTS, enabled: false }).edgeRefine).toBe(false);
        expect(getCutoutWorkerConfig(CUTOUT_DEFAULTS).edgeRefine).toEqual({
            defringePasses: 3,
            erodeRadius: 1,
            alphaCutoff: 12,
            alphaSolid: 250,
        });
    });

    it('loads persisted json with fallbacks', () => {
        expect(loadSettings('{bad').enabled).toBe(true);
        expect(loadSettings({ enabled: false, erodeRadius: 9 }).erodeRadius).toBe(4);
    });

    it('gives an untyped download a mime the cutout engine accepts', async () => {
        const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
        expect(imageMimeFromBytes(png)).toBe('image/png');
        expect(imageMimeFromBytes(jpeg)).toBe('image/jpeg');
        const fixed = await ensureCutoutSourceBlob(new Blob([png]));
        expect(fixed.type).toBe('image/png');
        const typed = new Blob([jpeg], { type: 'image/jpeg' });
        expect(await ensureCutoutSourceBlob(typed)).toBe(typed);
    });

    it('maps progress keys', () => {
        expect(formatProgress('fetch:model', 1, 2)).toBe('加载模型: 50%');
        expect(formatProgress('compute:refine', 1, 1)).toBe('优化边缘...');
        expect(progressPercent('inference', 50)).toBe(61);
    });

    it('refines edges in defringe → erode → cutoff order', () => {
        const w = 3;
        const h = 1;
        const data = new Uint8ClampedArray([
            200, 10, 10, 255,
            10, 240, 240, 40,
            10, 240, 240, 8,
        ]);
        expect(defringe(Uint8ClampedArray.from(data), w, h, 1, 250)).toBe(1);
        const eroded = Uint8ClampedArray.from(data);
        expect(erodeAlpha(eroded, w, h, 1)).toBe(1);
        expect(eroded[7]).toBeLessThan(40);
        const cut = Uint8ClampedArray.from(data);
        expect(alphaCutoff(cut, 12)).toBe(3);
        expect(cut[11]).toBe(0);
        refineEdges(data, w, h, { enabled: true, defringePasses: 1, erodeRadius: 1, alphaCutoff: 12, alphaSolid: 250 });
        expect(data[0]).toBeGreaterThan(10);
        expect(data[11]).toBe(0);
    });
});
