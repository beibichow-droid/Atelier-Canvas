import { describe, expect, it } from 'vitest';
import {
    appendGptImage2TransparentPromptHint,
    isGptImage2OfficialTransparentGroup,
    resolveGptImage2Background,
} from '../gptImage2OfficialSize';
import { normalizeGptImage2NodeSettings } from '../modelSettingsMemory';

describe('GPT Image 2 transparent background', () => {
    it('accepts official background values and rejects invalid values', () => {
        expect(resolveGptImage2Background('transparent')).toBe('transparent');
        expect(resolveGptImage2Background('opaque')).toBe('opaque');
        expect(resolveGptImage2Background('auto')).toBe('auto');
        expect(resolveGptImage2Background('invalid')).toBe('auto');
    });

    it('preserves transparent mode and forces PNG output when normalizing settings', () => {
        const settings: Record<string, unknown> = {
            ratio: '2048x1152',
            gptImage2AspectRatio: '16:9',
            gptImage2Resolution: '2k',
            gptImageBackground: 'transparent',
            gptImageOutputFormat: 'jpeg',
        };

        normalizeGptImage2NodeSettings(settings);

        expect(settings.gptImageBackground).toBe('transparent');
        expect(settings.gptImageOutputFormat).toBe('png');
    });

    it('detects official transparent groups and appends prompt hint', () => {
        expect(isGptImage2OfficialTransparentGroup('origin')).toBe(true);
        expect(isGptImage2OfficialTransparentGroup('openai官1')).toBe(true);
        expect(isGptImage2OfficialTransparentGroup('ssvip')).toBe(true);
        expect(isGptImage2OfficialTransparentGroup('default')).toBe(false);
        expect(appendGptImage2TransparentPromptHint('a red apple')).toMatch(/transparent background/i);
        expect(appendGptImage2TransparentPromptHint('apple with transparent background')).toBe(
            'apple with transparent background',
        );
    });
});
