import { describe, expect, it } from 'vitest';
import { convertSeedance20FalPromptTags } from '../seedance20Fal';
import { convertSeedance20MiniFalPromptTags } from '../seedance20MiniFal';
import { convertSeedance20FastFalPromptTags } from '../seedance20FastFal';
import { convertSeedance25FalPromptTags } from '../seedance25Fal';

describe.each([
    ['2.0', convertSeedance20FalPromptTags],
    ['2.0 Mini', convertSeedance20MiniFalPromptTags],
    ['2.0 Fast', convertSeedance20FastFalPromptTags],
    ['2.5', convertSeedance25FalPromptTags],
] as const)('Seedance %s mixed-media references', (_, convert) => {
    const strip = (['video', 'image', 'audio', 'image', 'video', 'audio'] as const).map(type => ({ type }));

    it('keeps explicit media numbers separate from global slot numbers', () => {
        expect(convert('@视频1 @图片1 @音频1 @图片2 @视频2 @音频2', strip))
            .toBe('@Video1 @Image1 @Audio1 @Image2 @Video2 @Audio2');
        expect(convert('@1 @2 @3 @4 @5 @6', strip))
            .toBe('@Video1 @Image1 @Audio1 @Image2 @Video2 @Audio2');
        expect(convert('@Video1 @Image1 @Audio1 图片2 视频2 音频2', strip))
            .toBe('@Video1 @Image1 @Audio1 @Image2 @Video2 @Audio2');
    });

    it('does not rebind a missing typed reference to a different media type', () => {
        expect(convert('@图片3 @音频3 @视频3', strip)).toBe('@图片3 @音频3 @视频3');
    });
});
