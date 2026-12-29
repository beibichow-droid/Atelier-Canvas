import { describe, expect, it } from 'vitest';
import {
    findPromptReferenceTokenEndingAt,
    formatPromptReferencePillDisplayLabel,
    expandPromptReferenceTags,
    parsePromptReferenceTokenPosition,
    referenceStripTypeLabel,
    normalizePromptReferenceTags,
    promptReferenceTokensEquivalent,
    removePromptReferenceTokenAtOffset,
    removePromptReferenceTokenFromText,
} from '../referenceStripAtTag';

const mixedRefs = (['video', 'image', 'audio', 'image', 'video', 'audio'] as const).map(
    (mediaType, index) => ({ mediaType, position1Based: index + 1 }),
);

describe('mixed-media reference numbering', () => {
    it('resolves typed references by their own media sequence and keeps legacy slots', () => {
        for (const [token, position] of [
            ['@视频1', 1], ['@图片1', 2], ['@音频1', 3],
            ['@图片2', 4], ['@视频2', 5], ['@音频2', 6],
            ['@4', 4], ['@img4', 4],
        ] as const) expect(parsePromptReferenceTokenPosition(token, mixedRefs)).toBe(position);
        expect(parsePromptReferenceTokenPosition('@图片3', mixedRefs)).toBeNull();
        expect(parsePromptReferenceTokenPosition('@音频1', mixedRefs.slice(0, 2))).toBeNull();
    });

    it('does not confuse the first video, image and audio when comparing or removing tags', () => {
        expect(promptReferenceTokensEquivalent('@视频1', '@图片1')).toBe(false);
        expect(promptReferenceTokensEquivalent('@音频1', '@视频1')).toBe(false);
        expect(promptReferenceTokensEquivalent('@2', '@图片1', mixedRefs)).toBe(true);
        expect(promptReferenceTokensEquivalent('@1', '@图片1', mixedRefs)).toBe(false);
        expect(removePromptReferenceTokenFromText('@视频1 @图片1 @音频1', '@图片1', mixedRefs))
            .toBe('@视频1 @音频1');
        expect(removePromptReferenceTokenAtOffset('@视频1 @图片1 @音频1', 0, '@2', mixedRefs))
            .toBe('@视频1 @音频1');
    });

    it('uses the same per-type numbers for labels and API text', () => {
        const labels = mixedRefs.map(ref => referenceStripTypeLabel(ref.mediaType, ref.position1Based, mixedRefs));
        expect(labels).toEqual(['视频1', '图片1', '音频1', '图片2', '视频2', '音频2']);
        expect(expandPromptReferenceTags('@1 @2 @3 @4 @5 @6 / @视频1 @图片1 @音频1',
            mixedRefs.map(ref => ({ type: ref.mediaType })))).toBe(labels.join(' ') + ' / 视频1 图片1 音频1');
        expect(formatPromptReferencePillDisplayLabel('image', 4, undefined, mixedRefs)).toBe('图片2');
        expect(normalizePromptReferenceTags('@视频1 @图片1 @音频1 @图片2 @视频2 @音频2 @img4', mixedRefs))
            .toBe('@1 @2 @3 @4 @5 @6 @img4');
    });

    it('keeps type ordinals aligned with list order for sparse labels and six-image/two-audio references', () => {
        const sparse = [{ mediaType: 'image' as const, position1Based: 9 }, { mediaType: 'image' as const, position1Based: 4 }];
        expect(referenceStripTypeLabel('image', 9, sparse)).toBe('图片1');
        expect(parsePromptReferenceTokenPosition('@图片2', sparse)).toBe(4);
        const refs = [...Array(6).fill('image'), 'audio', 'audio'].map((mediaType, index) => ({
            mediaType: mediaType as 'image' | 'audio', position1Based: index + 1,
        }));
        expect(parsePromptReferenceTokenPosition('@音频1', refs)).toBe(7);
        expect(parsePromptReferenceTokenPosition('@音频2', refs)).toBe(8);
        expect(normalizePromptReferenceTags('@图片1 @图片6 @音频1 @音频2', refs)).toBe('@1 @6 @7 @8');
    });
});

describe('prompt reference display names', () => {
    it('uses the asset name in studio without changing the canvas default', () => {
        expect(formatPromptReferencePillDisplayLabel('image', 2, '角色参考.jpg')).toBe('角色参考.jpg');
        expect(formatPromptReferencePillDisplayLabel('image', 2)).toBe('图片2');
        expect(formatPromptReferencePillDisplayLabel('video', 3, '  ')).toBe('视频3');
    });
});

describe('promptReferenceTokensEquivalent', () => {
    it('treats @3 and @图片3 as the same slot', () => {
        expect(promptReferenceTokensEquivalent('@3', '@图片3')).toBe(true);
        expect(promptReferenceTokensEquivalent('@图片3', '@3')).toBe(true);
        expect(promptReferenceTokensEquivalent('@3', '@视频3')).toBe(true);
    });

    it('does not treat different slots as equivalent', () => {
        expect(promptReferenceTokensEquivalent('@3', '@4')).toBe(false);
        expect(promptReferenceTokensEquivalent('@图片3', '@图片4')).toBe(false);
    });
});

describe('removePromptReferenceTokenFromText', () => {
    it('removes @图片N when the pill stores @N', () => {
        expect(removePromptReferenceTokenFromText('开场 @图片3 动作', '@3')).toBe('开场 动作');
    });

    it('removes only the first equivalent token', () => {
        expect(removePromptReferenceTokenFromText('@3 然后 @3', '@3')).toBe('然后 @3');
    });
});

describe('removePromptReferenceTokenAtOffset', () => {
    it('removes the token at the clicked offset, not an earlier duplicate', () => {
        const text = '@3 然后 @3 结束';
        const second = text.lastIndexOf('@3');
        expect(removePromptReferenceTokenAtOffset(text, second, '@3')).toBe('@3 然后 结束');
    });

    it('falls back to equivalent-token match when offset is stale', () => {
        expect(removePromptReferenceTokenAtOffset('开场 @图片5 收', 0, '@5')).toBe('开场 收');
    });
});

describe('findPromptReferenceTokenEndingAt', () => {
    it('finds a token that ends at the caret', () => {
        const text = '开场 @3';
        expect(findPromptReferenceTokenEndingAt(text, text.length)).toEqual({
            start: 3,
            end: text.length,
            token: '@3',
        });
    });

    it('returns null when a typed @ is separated by a space', () => {
        const text = '开场 @3 ';
        expect(findPromptReferenceTokenEndingAt(text, text.length)).toBeNull();
    });
});
