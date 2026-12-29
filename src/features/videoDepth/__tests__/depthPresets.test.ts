import { describe, expect, it } from 'vitest';
import { describeDepthPreset, DEPTH_PRESETS, fitDepthScale, isDepthPresetDisabled } from '../depthPresets';

describe('depthPresets', () => {
    it('only shrinks and keeps even sides', () => {
        expect(fitDepthScale(1920, 1080, {})).toEqual({ width: 1920, height: 1080 });
        expect(fitDepthScale(1920, 1080, { short: 720 })).toEqual({ width: 1280, height: 720 });
        expect(fitDepthScale(720, 1280, { short: 480 })).toEqual({ width: 480, height: 852 });
    });

    it('disables upscale presets except the recommended source cap', () => {
        const [source, p720, p480] = DEPTH_PRESETS;
        expect(isDepthPresetDisabled(source, 720)).toBe(false);
        expect(isDepthPresetDisabled(p720, 720)).toBe(true);
        expect(isDepthPresetDisabled(p480, 720)).toBe(false);
        expect(describeDepthPreset(p720, 720, 1280)).toBe('不适用');
        expect(describeDepthPreset(source, 1920, 1080)).toBe('1920 × 1080');
    });
});
