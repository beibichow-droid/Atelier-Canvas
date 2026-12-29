import { describe, expect, it } from 'vitest';
import {
    FINE_STEP,
    SNAP_PX,
    buildRulerTicks,
    durationOf,
    fitDuration,
    formatSeconds,
    formatTimecode,
    isOutsideRange,
    isRangeValid,
    keepFromStart,
    keepToEnd,
    parseTimecode,
    rangeHint,
    setEnd,
    setStart,
    snapTime,
    thumbCount,
    thumbTimestamps,
    toPercent,
} from '../trimCore';

const S = (start: number, end: number, total: number, minDuration = 1, maxDuration = 60) => ({
    start,
    end,
    total,
    minDuration,
    maxDuration,
});

describe('trimCore', () => {
    it('keeps the original timecode rounding quirks', () => {
        expect(FINE_STEP).toBeCloseTo(1 / 30);
        expect(SNAP_PX).toBe(6);
        expect(formatTimecode(0)).toBe('00:00.00');
        expect(formatTimecode(15.06)).toBe('00:15.06');
        expect(formatTimecode(14.9999999)).toBe('00:15.00');
        expect(formatTimecode(59.999)).toBe('00:59.99');
        expect(formatTimecode(3600)).toBe('1:00:00.00');
        expect(formatSeconds(15.06)).toBe('15.1 秒');
    });

    it('parses loose timecodes', () => {
        expect(parseTimecode('15')).toBe(15);
        expect(parseTimecode('1:30.25')).toBe(90.25);
        expect(parseTimecode('1:02:03')).toBe(3723);
        expect(parseTimecode('1:')).toBeNull();
        expect(parseTimecode('abc')).toBeNull();
    });

    it('pulls the opposite handle when the range is too long', () => {
        expect(setStart(5, S(0, 30, 60))).toEqual({ start: 5, end: 30 });
        expect(setStart(29.5, S(0, 30, 60))).toEqual({ start: 29, end: 30 });
        expect(setStart(5, S(10, 80, 120, 1, 60))).toEqual({ start: 5, end: 65 });
        expect(setEnd(70, S(0, 30, 120, 1, 60))).toEqual({ start: 10, end: 70 });
    });

    it('shifts the whole range backward when fitDuration overflows the tail', () => {
        expect(fitDuration(20, S(50, 60, 60))).toEqual({ start: 40, end: 60 });
        expect(keepFromStart(S(10, 20, 15.06, 1, 60))).toEqual({ start: 0, end: 15.06 });
        expect(keepToEnd(S(0, 10, 80, 1, 15))).toEqual({ start: 65, end: 80 });
    });

    it('validates duration with the original 0.001 tolerance', () => {
        expect(isRangeValid(0.999, 1, 60)).toBe(true);
        expect(isRangeValid(0.99, 1, 60)).toBe(false);
        expect(rangeHint(0.5, 1, 60)).toBe('至少保留 1 秒');
        expect(isOutsideRange(0.2, { start: 1, end: 4 })).toBe(true);
        expect(durationOf({ start: 2, end: 8 })).toBe(6);
        expect(toPercent(30, 60)).toBe(50);
    });

    it('snaps playhead first and skips snap while Alt is held', () => {
        expect(snapTime(3.02, 600, 60, [3, 0, 60], false)).toBe(3);
        expect(snapTime(3.02, 600, 60, [3, 0, 60], true)).toBe(3.02);
    });

    it('builds sparse ruler ticks and filmstrip timestamps', () => {
        const ticks = buildRulerTicks(60, 720);
        expect(ticks.some((tick) => tick.major && tick.label === '0:00')).toBe(true);
        expect(ticks.at(-1)?.label).toBe('');
        expect(thumbCount(720, 16 / 9)).toBeGreaterThanOrEqual(8);
        expect(thumbTimestamps(2, 10)).toEqual([2.5, 7.5]);
    });
});
