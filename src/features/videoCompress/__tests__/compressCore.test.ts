import { describe, expect, it } from 'vitest';
import {
    DEFAULT_PRESET,
    MAX_PIXELS,
    even,
    fitWithinMaxPixels,
    formatPixels,
    isFpsDisabled,
    isPresetDisabled,
    resolvePreset,
    targetFps,
    PRESETS,
    FPS_OPTIONS,
} from '../compressCore';

describe('compressCore', () => {
    it('keeps the original even / max-pixel rules', () => {
        expect(even(853.33)).toBe(852);
        expect(even(1)).toBe(2);
        expect(MAX_PIXELS).toBe(2086876);
        expect(DEFAULT_PRESET).toBe('fit');
        expect(formatPixels(1920 * 1080)).toBe('207 万像素');
        expect(formatPixels(MAX_PIXELS)).toBe('209 万像素');
    });

    it('resolves 1920×1080 presets like the original dialog', () => {
        const src = { width: 1920, height: 1080 };
        expect(resolvePreset(PRESETS[0], src)).toEqual({ width: 1920, height: 1080, pixels: 2073600, percent: 100 });
        expect(resolvePreset(PRESETS.find((p) => p.key === '720'), src)).toEqual({
            width: 1280,
            height: 720,
            pixels: 921600,
            percent: 44,
        });
        expect(resolvePreset(PRESETS.find((p) => p.key === '480'), src)).toEqual({
            width: 852,
            height: 480,
            pixels: 408960,
            percent: 20,
        });
        expect(isPresetDisabled(PRESETS.find((p) => p.key === '1080'), 1080)).toBe(true);
        expect(isPresetDisabled(PRESETS[0], 1080)).toBe(false);
    });

    it('shrinks 4K into the pixel cap and only allows lower fps', () => {
        expect(fitWithinMaxPixels(3840, 2160)).toEqual({ width: 1926, height: 1082 });
        expect(isFpsDisabled(FPS_OPTIONS.find((o) => o.key === '30'), 24)).toBe(true);
        expect(isFpsDisabled(FPS_OPTIONS.find((o) => o.key === '15'), 24)).toBe(false);
        expect(targetFps('30', 24)).toBeNull();
        expect(targetFps('15', 24)).toBe(15);
        expect(targetFps('keep', 60)).toBeNull();
    });
});
