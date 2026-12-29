import { describe, expect, it } from 'vitest';
import { areHistoryCardGridLayoutsEqual, getHistoryVisibleRows } from './historyVirtualRows';

describe('history virtual rows', () => {
    it('matches the previous range for mixed card heights, row gaps and scroll limits', () => {
        const heights = Array.from({ length: 300 }, (_, i) => i % 7 ? 200 : 216);
        let offset = 8;
        const offsets = heights.map(height => { const top = offset; offset += height + 8; return top; });
        for (const top of [-10, 0, ...offsets.flatMap((value, i) => [value, value + heights[i], value + heights[i] + 1]), offset + 100]) {
            for (const height of [1, 500, 1000]) {
                const start = offsets.findIndex((value, i) => value + heights[i] >= top);
                const end = offsets.findIndex(value => value > top + height);
                expect(getHistoryVisibleRows(offsets, heights, top, height, 1)).toEqual({
                    visibleStartRow: Math.max(0, (start < 0 ? heights.length - 1 : start) - 1),
                    visibleEndRow: Math.min(heights.length - 1, (end < 0 ? heights.length - 1 : end) + 1),
                });
            }
        }
        expect(getHistoryVisibleRows([], [], 0, 500, 1)).toEqual({ visibleStartRow: 0, visibleEndRow: 0 });
    });
    it('uses logarithmic row reads even near the bottom of a long history', () => {
        let reads = 0;
        const offsets = new Proxy(Array.from({ length: 100_000 }, (_, i) => i * 208 + 8), {
            get(target, key, receiver) { if (/^\d+$/.test(String(key))) reads++; return Reflect.get(target, key, receiver); },
        });
        getHistoryVisibleRows(offsets, Array(100_000).fill(200), 19_000_000, 800, 1);
        expect(reads).toBeLessThan(40);
    });
});

describe('history card grid layout equality', () => {
    const base = { row: 0, col: 0, cols: 2, cardWidth: 108, rowHeight: 104, rowOffset: 6, gap: 6 };

    it('returns true when every layout field matches', () => {
        expect(areHistoryCardGridLayoutsEqual(base, { ...base })).toBe(true);
        expect(areHistoryCardGridLayoutsEqual(undefined, undefined)).toBe(true);
    });

    it('detects column shifts within the same row', () => {
        expect(areHistoryCardGridLayoutsEqual(base, { ...base, col: 1 })).toBe(false);
    });

    it('detects changes to cols, row, gap, width, height, offset, or presence', () => {
        expect(areHistoryCardGridLayoutsEqual(base, { ...base, cols: 1 })).toBe(false);
        expect(areHistoryCardGridLayoutsEqual(base, { ...base, row: 1 })).toBe(false);
        expect(areHistoryCardGridLayoutsEqual(base, { ...base, gap: 8 })).toBe(false);
        expect(areHistoryCardGridLayoutsEqual(base, { ...base, cardWidth: 105 })).toBe(false);
        expect(areHistoryCardGridLayoutsEqual(base, { ...base, rowHeight: 200 })).toBe(false);
        expect(areHistoryCardGridLayoutsEqual(base, { ...base, rowOffset: 116 })).toBe(false);
        expect(areHistoryCardGridLayoutsEqual(base, undefined)).toBe(false);
        expect(areHistoryCardGridLayoutsEqual(undefined, base)).toBe(false);
    });
});
