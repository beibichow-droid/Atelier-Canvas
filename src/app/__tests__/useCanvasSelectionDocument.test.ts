import { describe, expect, it } from 'vitest';
import { isCanvasBoxSelectMultiChrome } from '../useCanvasSelectionDocument';

describe('box-select multi chrome', () => {
    it('only lights the multi class when bounds are shown and two-plus nodes are selected', () => {
        expect(isCanvasBoxSelectMultiChrome(true, 2)).toBe(true);
        expect(isCanvasBoxSelectMultiChrome(true, 1)).toBe(false);
        expect(isCanvasBoxSelectMultiChrome(false, 4)).toBe(false);
        expect(isCanvasBoxSelectMultiChrome(true, 0)).toBe(false);
    });
});
