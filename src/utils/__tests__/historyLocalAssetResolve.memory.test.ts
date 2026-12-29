import { describe, expect, it } from 'vitest';
import { isSizeLikelyPreviewNotOriginal } from '../historyLocalAssetResolve';

describe('local original size gate', () => {
    it('does not treat large files as preview', () => {
        expect(isSizeLikelyPreviewNotOriginal('task', 201 * 1024)).toBe(false);
        expect(isSizeLikelyPreviewNotOriginal('task', 80 * 1024)).toBe(false);
        expect(isSizeLikelyPreviewNotOriginal('task', 32 * 1024)).toBe(true);
    });

    it('compares against preview manifest size instead of reading the preview blob', () => {
        expect(isSizeLikelyPreviewNotOriginal('task', 40 * 1024, 38 * 1024)).toBe(true);
        expect(isSizeLikelyPreviewNotOriginal('task', 120 * 1024, 38 * 1024)).toBe(false);
    });
});
