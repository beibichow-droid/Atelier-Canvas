import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
    NanoBanana3FalSettings,
    buildNb3BackgroundPatch,
    buildNb3OutputFormatPatch,
    formatNanoBanana3FalSummary,
} from './NanoBanana3FalSettings';

describe('formatNanoBanana3FalSummary', () => {
    it('returns undefined when all parameters are default', () => {
        expect(formatNanoBanana3FalSummary({})).toBeUndefined();
        expect(
            formatNanoBanana3FalSummary({
                nb3ThinkingLevel: 'medium',
                nb3Background: 'auto',
                gptImageOutputFormat: 'png',
                falSafetyTolerance: '4',
                falEnableWebSearch: false,
                nb3SvgLayering: false,
            }),
        ).toBeUndefined();
    });

    it('formats up to two non-default flags cleanly', () => {
        expect(
            formatNanoBanana3FalSummary({
                nb3Background: 'transparent',
                nb3SvgLayering: true,
            }),
        ).toBe('SVG · 透明底');
    });

    it('collapses overflow count when more than two non-default flags are active', () => {
        expect(
            formatNanoBanana3FalSummary({
                nb3SvgLayering: true,
                nb3Background: 'transparent',
                nb3ThinkingLevel: 'high',
                falEnableWebSearch: true,
            }),
        ).toBe('SVG · 透明底 +2');
    });
});

describe('background and output format coupling', () => {
    it('forces png when switching to transparent background from jpeg', () => {
        expect(buildNb3BackgroundPatch('transparent', 'jpeg')).toEqual({
            patch: { nb3Background: 'transparent', gptImageOutputFormat: 'png' },
            memoryPatch: { gptImageOutputFormat: 'png' },
        });
    });

    it('keeps format untouched when switching to opaque background', () => {
        expect(buildNb3BackgroundPatch('opaque', 'jpeg')).toEqual({
            patch: { nb3Background: 'opaque' },
        });
    });

    it('resets transparent background to auto when switching format away from png', () => {
        expect(buildNb3OutputFormatPatch('webp', 'transparent')).toEqual({
            patch: { gptImageOutputFormat: 'webp', nb3Background: 'auto' },
            memoryPatch: { gptImageOutputFormat: 'webp' },
        });
    });
});

describe('NanoBanana3FalSettings markup', () => {
    it('renders all grouped sections and optional SVG download action', () => {
        const html = renderToStaticMarkup(
            <NanoBanana3FalSettings
                isDark={true}
                settings={{
                    nb3ThinkingLevel: 'medium',
                    nb3Background: 'auto',
                    gptImageOutputFormat: 'png',
                    falSafetyTolerance: '4',
                    falEnableWebSearch: false,
                    nb3SvgLayering: true,
                    nb3LastSvgUrl: 'https://example.com/layered.svg',
                }}
                onUpdateSettings={vi.fn()}
            />,
        );
        expect(html).toContain('思考等级');
        expect(html).toContain('背景');
        expect(html).toContain('输出格式');
        expect(html).toContain('审核松紧');
        expect(html).toContain('联网检索');
        expect(html).toContain('分层 SVG');
        expect(html).toContain('下载上一次分层 SVG');
    });
});
