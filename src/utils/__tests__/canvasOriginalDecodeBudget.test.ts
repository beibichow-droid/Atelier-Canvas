import { describe, expect, it, beforeEach } from 'vitest';
import {
    CANVAS_ORIGINAL_DECODE_MAX,
    decideCanvasOriginalDecode,
    releaseCanvasOriginalDecode,
    resetCanvasOriginalDecodeBudgetForTests,
    retainCanvasOriginalDecode,
} from '../canvasOriginalDecodeBudget';

describe('canvasOriginalDecodeBudget', () => {
    beforeEach(() => resetCanvasOriginalDecodeBudgetForTests());

    it('keeps an admitted image until the screen edge drops below 200', () => {
        expect(decideCanvasOriginalDecode({
            required: false, admitted: true, displayEdge: 210, bytes: 1000, usedCount: 1, usedBytes: 1000,
        })).toBe(true);
        expect(decideCanvasOriginalDecode({
            required: false, admitted: true, displayEdge: 199, bytes: 1000, usedCount: 1, usedBytes: 1000,
        })).toBe(false);
        expect(decideCanvasOriginalDecode({
            required: false, admitted: false, displayEdge: 230, bytes: 1000, usedCount: 0, usedBytes: 0,
        })).toBe(false);
    });

    it('always admits a tool and evicts an optional image past the cap', () => {
        for (let i = 0; i < CANVAS_ORIGINAL_DECODE_MAX; i += 1) {
            expect(retainCanvasOriginalDecode(`gif-${i}`, false, 400, 1000)).toBe(true);
        }
        expect(retainCanvasOriginalDecode('gif-extra', false, 400, 1000)).toBe(false);
        expect(retainCanvasOriginalDecode('crop', true, 80, 8_000_000)).toBe(true);
        expect(retainCanvasOriginalDecode('gif-0', false, 400, 1000)).toBe(false);
        releaseCanvasOriginalDecode('crop');
    });
});