import { describe, expect, it } from 'vitest';
import {
    compactResultApplyPlacement,
    compactResultBackSizes,
    compactResultDisplaySize,
    compactResultExpandCards,
    compactResultExpandGridSize,
    compactResultExpandRect,
    compactResultStackPose,
    peekCompactResultCount,
    peekLightShellStackBacks,
    peekLightShellStackBackSizes,
    shouldRevealCompactResultOverflow,
} from '../compactResultExpandLayout';

describe('compactResultApplyPlacement', () => {
    const source = { id: 'src', x: 40, y: 80, width: 300, height: 220 };

    it('parks the copy to the right of a 4-up expanded row', () => {
        expect(compactResultExpandGridSize(4, 300, 220)).toEqual({
            columns: 4,
            rows: 1,
            width: 1368,
            height: 220,
        });
        expect(compactResultApplyPlacement(source, 4, [source])).toEqual({
            x: 1464,
            y: 80,
        });
    });

    it('keeps walking right when the outer slot is already taken', () => {
        const taken = { id: 'copy-1', x: 1464, y: 80, width: 300, height: 220 };
        expect(compactResultApplyPlacement(source, 4, [source, taken])).toEqual({
            x: 1820,
            y: 80,
        });
    });
});

describe('compactResultExpandRect', () => {
    it('lays 3 results in one row, alts to the right of the primary', () => {
        expect(compactResultExpandRect(0, 3, 100, 200, 18)).toEqual({ x: 118, y: 0 });
        expect(compactResultExpandRect(1, 3, 100, 200, 18)).toEqual({ x: 236, y: 0 });
    });

    it('puts overflow alts on the row above when wrapping to 4 columns', () => {
        expect(compactResultExpandRect(0, 5, 100, 200, 18)).toEqual({ x: 0, y: -218 });
        expect(compactResultExpandRect(3, 5, 100, 200, 18)).toEqual({ x: 354, y: -218 });
    });
});

describe('compactResultDisplaySize', () => {
    it('keeps each result on its own display frame instead of the current node wrap', () => {
        expect(compactResultDisplaySize({ previewActualSize: '1024×1024' }, { width: 444, height: 250 })).toEqual({
            width: 250,
            height: 250,
        });
        expect(compactResultDisplaySize({ previewActualSize: '1920×1080' }, { width: 250, height: 250 })).toEqual({
            width: 444,
            height: 250,
        });
        expect(compactResultDisplaySize({ recipe: { settings: { ratio: '9:16' } } }, { width: 444, height: 250 })).toEqual({
            width: 250,
            height: 444,
        });
    });
});

describe('compactResultExpandCards', () => {
    it('lays mixed-size alts beside the primary without wrapping them to the primary frame', () => {
        const alt = { width: 444, height: 250 };
        const primary = { width: 250, height: 375 };
        expect(compactResultExpandCards([alt], 2, primary)).toEqual([
            { x: 306, y: 0, width: 444, height: 250 },
        ]);
    });
});

describe('compactResultBackSizes', () => {
    it('uses each stacked result size instead of the active card wrap', () => {
        expect(
            compactResultBackSizes(
                [
                    { previewActualSize: '1024×1024' },
                    { previewActualSize: '1920×1080' },
                ],
                1,
                { width: 444, height: 250 },
            ),
        ).toEqual([{ width: 250, height: 250 }]);
    });
});

describe('compactResultStackPose', () => {
    it('offsets each stacked back to the closed-card rest pose', () => {
        expect(compactResultStackPose(1)).toEqual({
            x: 10,
            y: 0,
            rotate: 5,
            scale: 1,
            opacity: 0.78,
        });
    });
});

describe('shouldRevealCompactResultOverflow', () => {
    it('keeps a single collapsed card clipped', () => {
        expect(shouldRevealCompactResultOverflow(0)).toBe(false);
        expect(shouldRevealCompactResultOverflow(1)).toBe(false);
        expect(shouldRevealCompactResultOverflow(1, false)).toBe(false);
    });

    it('reveals overflow for stacked or expanded multi results', () => {
        expect(shouldRevealCompactResultOverflow(2)).toBe(true);
        expect(shouldRevealCompactResultOverflow(4, false)).toBe(true);
        expect(shouldRevealCompactResultOverflow(2, true)).toBe(true);
    });
});

describe('peekLightShellStackBacks', () => {
    it('reads array length only', () => {
        expect(peekCompactResultCount({ generationVersions: [{}, {}, {}, {}] })).toBe(4);
        expect(peekLightShellStackBacks({ generationVersions: [{}, {}, {}, {}] })).toBe(3);
        expect(peekLightShellStackBacks({ mjImages: ['a', 'b'] })).toBe(1);
    });

    it('stays off for a single result or an expanded gallery', () => {
        expect(peekLightShellStackBacks({ generationVersions: [{}] })).toBe(0);
        expect(peekLightShellStackBacks({
            generationVersions: [{}, {}],
            compactResultsExpanded: true,
        })).toBe(0);
        expect(peekLightShellStackBacks({
            generationVersions: [{}, {}, {}],
            compactResultsExpanded: true,
        }, { ignoreExpanded: true })).toBe(2);
    });

    it('keeps each light-shell back on its own size', () => {
        expect(
            peekLightShellStackBackSizes({
                activeGenerationVersionIndex: 1,
                generationVersions: [
                    { previewActualSize: '1024×1024' },
                    { previewActualSize: '1920×1080' },
                ],
            }, { width: 444, height: 250 }),
        ).toEqual([{ width: 250, height: 250 }]);
    });
});
