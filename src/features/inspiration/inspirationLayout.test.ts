import { describe, expect, it } from 'vitest';
import { INSPIRATION_FILL_ROW, inspirationPageFit } from './inspirationLayout';

describe('inspiration page fit', () => {
    const base = { paddingY: 24, gap: 16, cardHeight: 226, columns: 5, maxItems: 60 };

    it('keeps complete rows when leftover is small', () => {
        expect(inspirationPageFit({ ...base, viewportHeight: 24 + 226 + 16 + 226 + 226 * (INSPIRATION_FILL_ROW - 0.01) })).toEqual({ rows: 2, pageSize: 10 });
    });

    it('adds another row when leftover can still hold cards', () => {
        expect(inspirationPageFit({ ...base, viewportHeight: 24 + 226 + 16 + 226 + 226 * 0.4 })).toEqual({ rows: 3, pageSize: 15 });
        expect(inspirationPageFit({ ...base, viewportHeight: 24 + 226 + 16 + 226 + 16 + 226 - 10 })).toEqual({ rows: 3, pageSize: 15 });
    });

    it('fills a large window with more rows instead of capping at 30', () => {
        expect(inspirationPageFit({ ...base, viewportHeight: 24 + 4 * 226 + 3 * 16 })).toEqual({ rows: 4, pageSize: 20 });
        expect(inspirationPageFit({ ...base, columns: 8, viewportHeight: 24 + 4 * 226 + 3 * 16 })).toEqual({ rows: 4, pageSize: 32 });
    });

    it('stays a multiple of the column count', () => {
        expect(inspirationPageFit({ ...base, columns: 7, viewportHeight: 900 }).pageSize % 7).toBe(0);
    });
});
