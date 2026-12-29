import { describe, expect, it } from 'vitest';
import {
    ERR_NO_VIDEO_TRACK,
    MSG_CANCELLED,
    checkReversePrecondition,
    clampReverseRange,
    reverseOrder,
    reverseTimeline,
    sourceTimeForReverseFrame,
    toFriendlyReverseError,
} from '../reverseCore';

describe('reverseCore', () => {
    it('reverses frame order and rebuilds timestamps from each frame duration', () => {
        expect(reverseOrder(4)).toEqual([3, 2, 1, 0]);
        expect(reverseTimeline([0.1, 0.2, 0.3])).toEqual({
            order: [2, 1, 0],
            timestamps: [0, 0.3, 0.5],
            totalDuration: 0.6,
        });
    });

    it('clamps the reverse window inside the source duration', () => {
        expect(clampReverseRange(-1, 99, 10)).toEqual({ start: 0, end: 10 });
        expect(clampReverseRange(2, 5, 10)).toEqual({ start: 2, end: 5 });
        expect(clampReverseRange(9.99, 10, 10).end).toBe(10);
        expect(clampReverseRange(0, 0, 8).end).toBeGreaterThanOrEqual(0.02);
    });

    it('maps output frames back onto the source timeline in reverse', () => {
        expect(sourceTimeForReverseFrame(0, 5, 1, 6)).toBeCloseTo(6);
        expect(sourceTimeForReverseFrame(4, 5, 1, 6)).toBeCloseTo(1.001, 3);
        expect(sourceTimeForReverseFrame(0, 1, 0, 3)).toBeCloseTo(2.999, 3);
    });

    it('requires a video track and keeps the original error copy', () => {
        expect(checkReversePrecondition(null)).toBe(ERR_NO_VIDEO_TRACK);
        expect(checkReversePrecondition({ hasVideoTrack: false })).toBe(ERR_NO_VIDEO_TRACK);
        expect(checkReversePrecondition({ hasVideoTrack: true })).toBeNull();
        expect(toFriendlyReverseError({ cancelled: true })).toBe(MSG_CANCELLED);
        expect(toFriendlyReverseError(new Error(''))).toBe('视频倒序处理失败');
    });
});
