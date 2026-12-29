import { describe, expect, it } from 'vitest';
import {
    COMPARE_DEFAULT_POS,
    comparePosFromClientX,
    fitCompareStage,
    fitSideBySideStage,
    nudgeComparePos,
    quantizeComparePos,
    compareModeUsesSlider,
    countCompareIncoming,
    readCompareMode,
    readComparePos,
    resolveCompareInputs,
    shouldHoldCompareDisplay,
    shouldShowCompareEmptyPlaceholder,
} from '../imageCompareLogic';

describe('imageCompareLogic', () => {
    it('resolves left/right from connection order and swap', () => {
        expect(resolveCompareInputs([], false)).toEqual({
            left: undefined,
            right: undefined,
            hasSecond: false,
            extraCount: 0,
        });
        expect(resolveCompareInputs(['a'], false)).toEqual({
            left: 'a',
            right: 'a',
            hasSecond: false,
            extraCount: 0,
        });
        expect(resolveCompareInputs(['a', 'b', 'c'], false)).toEqual({
            left: 'a',
            right: 'b',
            hasSecond: true,
            extraCount: 1,
        });
        expect(resolveCompareInputs(['a', 'b'], true)).toEqual({
            left: 'b',
            right: 'a',
            hasSecond: true,
            extraCount: 0,
        });
        expect(resolveCompareInputs(['a'], true)).toEqual({
            left: 'a',
            right: 'a',
            hasSecond: false,
            extraCount: 0,
        });
    });

    it('keeps the compare stage when incoming edges exist but OSS URLs are briefly empty', () => {
        expect(countCompareIncoming([
            { to: 'cmp', inputType: 'default' },
            { to: 'cmp', inputType: 'oref' },
            { to: 'other' },
        ], 'cmp')).toBe(1);
        expect(shouldShowCompareEmptyPlaceholder(undefined, 1)).toBe(false);
        expect(shouldShowCompareEmptyPlaceholder('', 0)).toBe(true);
        expect(shouldHoldCompareDisplay('', 2)).toBe(true);
        expect(shouldHoldCompareDisplay('https://oss.example/a.png', 2)).toBe(false);
    });

    it('quantizes slider position and maps pointer x', () => {
        expect(readComparePos(undefined)).toBe(COMPARE_DEFAULT_POS);
        expect(readComparePos({ comparePos: 80 })).toBe(80);
        expect(quantizeComparePos(33.333)).toBe(33.3);
        expect(comparePosFromClientX(50, { left: 0, width: 100 }, 10)).toBe(50);
        expect(comparePosFromClientX(50, { left: 0, width: 100 }, 50)).toBeNull();
        expect(comparePosFromClientX(10, { left: 0, width: 0 }, 50)).toBeNull();
        expect(comparePosFromClientX(-20, { left: 0, width: 100 }, 50)).toBe(0);
        expect(nudgeComparePos(50, -1)).toBe(49);
        expect(nudgeComparePos(0.2, -1)).toBe(0);
        expect(nudgeComparePos(99, 10)).toBe(100);
    });

    it('reads compare mode and which modes keep the slider', () => {
        expect(readCompareMode(undefined)).toBe('slider');
        expect(readCompareMode({ compareMode: 'overlay' })).toBe('overlay');
        expect(readCompareMode({ compareMode: 'nope' })).toBe('slider');
        expect(compareModeUsesSlider('slider')).toBe(true);
        expect(compareModeUsesSlider('overlay')).toBe(true);
        expect(compareModeUsesSlider('sideBySide')).toBe(false);
        expect(compareModeUsesSlider('tap')).toBe(false);
        expect(readCompareMode({ compareMode: 'tap' })).toBe('tap');
        expect(readCompareMode({ compareMode: 'difference' })).toBe('tap');
    });

    it('fits the compare stage to the first image aspect', () => {
        expect(fitCompareStage(400, 350, 1)).toEqual({ width: 350, height: 350 });
        expect(fitCompareStage(400, 350, 16 / 9)).toEqual({ width: 400, height: 400 / (16 / 9) });
        expect(fitCompareStage(400, 200, 16 / 9)).toEqual({ width: 200 * (16 / 9), height: 200 });
        expect(fitCompareStage(0, 100, 1)).toEqual({ width: 0, height: 100 });
        expect(fitSideBySideStage(400, 200, 1, 2)).toEqual({
            width: 400,
            height: 400 / 3,
            leftWidth: 400 / 3,
            rightWidth: 800 / 3,
        });
    });
});
