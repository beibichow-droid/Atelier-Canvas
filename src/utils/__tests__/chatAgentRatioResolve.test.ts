import { describe, expect, it } from 'vitest';
import {
    extractExplicitRatioFromText,
    parsePixelSizeFromFacts,
    pickSourceSizeFromCanvasNodes,
    resolveAgentGenerationRatio,
    shouldAskAgentRatio,
    snapRatioFromSourceSize,
} from '../chatAgentRatioResolve';

it('limits Gemini GIF ratio decisions to its two available orientations', () => {
    const options = { modelId: 'gemini-web-image:neon', geminiImageFormat: 'gif' };
    expect(resolveAgentGenerationRatio({ ...options, userText: '竖版 9:16' }).ratio).toBe('9:16');
    expect(['16:9', '9:16']).toContain(resolveAgentGenerationRatio({ ...options, prefsRatio: '1:1', requireDefault: true }).ratio);
});

const CANVAS_RATIOS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'];

describe('chatAgentRatioResolve', () => {
    it('snaps source pixels to the nearest canvas model ratio', () => {
        expect(snapRatioFromSourceSize({ width: 1080, height: 1920 }, CANVAS_RATIOS)).toBe('9:16');
        expect(snapRatioFromSourceSize({ width: 1200, height: 1600 }, CANVAS_RATIOS)).toBe('3:4');
        expect(snapRatioFromSourceSize({ width: 1920, height: 1080 }, CANVAS_RATIOS)).toBe('16:9');
        expect(snapRatioFromSourceSize({ width: 1000, height: 1000 }, CANVAS_RATIOS)).toBe('1:1');
    });

    it('reads user text and pixel-fact sizes', () => {
        expect(extractExplicitRatioFromText('帮我做竖版 9:16 海报', CANVAS_RATIOS)).toBe('9:16');
        expect(extractExplicitRatioFromText('横版封面', CANVAS_RATIOS)).toBe('16:9');
        expect(parsePixelSizeFromFacts('图1名称：海报\n像素尺寸：1080×1920\n可见文字：「落地生根」')).toEqual({
            width: 1080,
            height: 1920,
        });
    });

    it('prefers locked prefs, then user text, then source snap, then model default', () => {
        expect(resolveAgentGenerationRatio({
            prefsRatio: '3:4',
            userText: '竖版 9:16',
            sourceSize: { width: 1920, height: 1080 },
            candidateRatios: CANVAS_RATIOS,
        })).toMatchObject({ ratio: '3:4', source: 'user_pref' });

        expect(resolveAgentGenerationRatio({
            prefsRatio: '智能',
            userText: '做一张竖版海报',
            sourceSize: { width: 1920, height: 1080 },
            candidateRatios: CANVAS_RATIOS,
        })).toMatchObject({ ratio: '9:16', source: 'user_text' });

        expect(resolveAgentGenerationRatio({
            prefsRatio: '智能',
            userText: '按图一做一张海报',
            sourceSize: { width: 1080, height: 1350 },
            candidateRatios: [...CANVAS_RATIOS, '4:5'],
        })).toMatchObject({ ratio: '4:5', source: 'source_snap' });

        expect(resolveAgentGenerationRatio({
            prefsRatio: '智能',
            userText: '做一张海报',
            candidateRatios: CANVAS_RATIOS,
            requireDefault: true,
        })).toMatchObject({ ratio: '16:9', source: 'model_default' });
    });

    it('asks when the canvas ratio is 智能 and the user did not name one', () => {
        expect(shouldAskAgentRatio({
            prefsRatio: '智能',
            userText: '做一张海报',
        })).toBe(true);
        expect(shouldAskAgentRatio({
            askMode: 'auto',
            prefsRatio: '智能',
            userText: '做一张海报',
        })).toBe(true);
        expect(shouldAskAgentRatio({
            prefsRatio: '智能',
            userText: '按图一做海报',
            sourceSize: { width: 1080, height: 1920 },
        })).toBe(true);
        expect(shouldAskAgentRatio({
            prefsRatio: '智能',
            userText: '做一张竖版海报',
        })).toBe(false);
        expect(shouldAskAgentRatio({
            prefsRatio: '3:4',
            userText: '做一张海报',
        })).toBe(false);
        expect(shouldAskAgentRatio({
            prefsRatio: '智能',
            userText: '做一张海报',
            askFeedback: '9:16',
        })).toBe(false);
    });

    it('uses selected canvas media as the source shape', () => {
        expect(pickSourceSizeFromCanvasNodes([
            { type: 'input-image', hasMedia: true, imageSize: '1920×1080' },
            { type: 'input-image', hasMedia: true, isSelected: true, imageSize: '1080×1920' },
        ])).toEqual({ width: 1080, height: 1920 });
    });
});
