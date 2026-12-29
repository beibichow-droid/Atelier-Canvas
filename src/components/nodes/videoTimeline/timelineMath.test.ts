import { describe, expect, it } from 'vitest';
import {
    canSplitClipAtTimelineTime,
    normalizeTimelineData,
    insertIndexFromTime,
    nextTimelinePlayback,
    reorderClips,
    resolveTimelinePosition,
    remainingTimelineCapacity,
    setClipEdgeAtSourceTime,
    layoutTimelineClips,
    resolveSnapTime,
    snapTime,
    splitClipAtTimelineTime,
    collectSnapTargets,
    formatTimelineTimecode,
    keyboardTimeStep,
    playheadSeekDelta,
    resolveRulerDuration,
    resolveRulerSteps,
    SNAP_ENTER_PIXELS,
    timelineDuration,
} from './timelineMath';
import type { VideoTimelineClip } from './types';

const clips: VideoTimelineClip[] = [
    { id: 'a', sourceId: 's', sourceStart: 2, sourceEnd: 5 },
    { id: 'b', sourceId: 's', sourceStart: 8, sourceEnd: 12 },
];

describe('video timeline math', () => {
    it('retains saved local sources and their edits while asset URLs are being restored', () => {
        const source = { id: 's', url: '', assetId: 'saved-local-video', fileName: 'clip.mp4', duration: 12 };
        expect(normalizeTimelineData([source], clips)).toEqual({ sources: [source], clips });
        expect(normalizeTimelineData([{ ...source, assetId: undefined }], clips)).toEqual({ sources: [], clips: [] });
    });
    it('maps compact timeline time back to source time', () => {
        expect(timelineDuration(clips)).toBe(7);
        expect(resolveTimelinePosition(clips, 4)).toMatchObject({
            clipIndex: 1,
            sourceTime: 9,
            timelineStart: 3,
        });
    });

    it('splits a clip without changing total duration', () => {
        const result = splitClipAtTimelineTime(clips, 1.25, () => 'split');
        expect(result?.clips).toHaveLength(3);
        expect(result?.clips[0].sourceEnd).toBe(3.25);
        expect(result?.clips[1]).toMatchObject({ id: 'split', sourceStart: 3.25, sourceEnd: 5 });
        expect(timelineDuration(result?.clips || [])).toBe(7);
    });

    it('advances playback to the next clip across the whole timeline', () => {
        expect(nextTimelinePlayback(clips, 'a')).toMatchObject({
            clip: { id: 'b' },
            clipIndex: 1,
            timelineTime: 3,
        });
        expect(nextTimelinePlayback(clips, 'b')).toBeNull();
        expect(nextTimelinePlayback(clips, 'missing')).toBeNull();
    });

    it('keeps cut points at least one second from either clip edge', () => {
        expect(canSplitClipAtTimelineTime(clips, 0.99)).toBe(false);
        expect(canSplitClipAtTimelineTime(clips, 1)).toBe(true);
        expect(canSplitClipAtTimelineTime(clips, 2.01)).toBe(false);
        expect(splitClipAtTimelineTime(clips, 0.99, () => 'split')).toBeNull();
    });

    it('snaps to clip edges unless precise mode is on', () => {
        expect(snapTime(2.92, [0, 3, 7], 0.15)).toEqual({ time: 3, snapped: true });
        expect(snapTime(2.92, [0, 3, 7], 0.15, true)).toEqual({ time: 2.92, snapped: false });
    });

    it('holds a snap inside 12px hysteresis and prefers the playhead', () => {
        const targets = collectSnapTargets(clips, { playheadTime: 4 });
        expect(layoutTimelineClips(clips)).toHaveLength(2);
        const pps = SNAP_ENTER_PIXELS / 0.1;
        expect(resolveSnapTime({ time: 3.05, targets, pixelsPerSecond: pps })).toMatchObject({
            time: 3,
            snapped: true,
            kind: 'clip-edge',
        });
        expect(resolveSnapTime({
            time: 3.12,
            targets,
            pixelsPerSecond: pps,
            previous: { time: 3, snapped: true, kind: 'clip-edge' },
        })).toMatchObject({ time: 3, snapped: true, kind: 'clip-edge' });
        expect(resolveSnapTime({ time: 4.05, targets, pixelsPerSecond: pps })).toMatchObject({
            time: 4,
            snapped: true,
            kind: 'playhead',
        });
        expect(resolveSnapTime({ time: 2.24, targets, pixelsPerSecond: pps })).toMatchObject({
            time: 2.2,
            snapped: false,
            kind: null,
        });
    });

    it('reorders clips and maps a pointer time to an insert index', () => {
        expect(reorderClips(clips, 'b', 0).map((clip) => clip.id)).toEqual(['b', 'a']);
        expect(insertIndexFromTime(clips, 1)).toBe(0);
        expect(insertIndexFromTime(clips, 5)).toBe(2);
    });

    it('sets in/out points without collapsing below one second', () => {
        expect(setClipEdgeAtSourceTime(clips, 'a', 'start', 3.5, 20)?.[0]).toMatchObject({ sourceStart: 3.5, sourceEnd: 5 });
        expect(setClipEdgeAtSourceTime(clips, 'a', 'end', 2.2, 20)).toBeNull();
        expect(remainingTimelineCapacity(clips)).toBeGreaterThan(1000);
    });

    it('formats preview timecode as HH:MM:SS', () => {
        expect(formatTimelineTimecode(838)).toBe('00:13:58');
        expect(formatTimelineTimecode(5703)).toBe('01:35:03');
        expect(formatTimelineTimecode(47.5)).toBe('00:00:47');
        expect(formatTimelineTimecode(47.5, true)).toBe('00:00:48');
    });

    it('steps the playhead like Jimeng: 1s arrows, 5s page/shift', () => {
        expect(keyboardTimeStep({ shiftKey: false })).toBe(1);
        expect(keyboardTimeStep({ shiftKey: true })).toBe(5);
        expect(playheadSeekDelta({ key: 'ArrowRight', shiftKey: false })).toBe(1);
        expect(playheadSeekDelta({ key: 'ArrowLeft', shiftKey: true })).toBe(-5);
        expect(playheadSeekDelta({ key: 'PageUp', shiftKey: false })).toBe(5);
        expect(playheadSeekDelta({ key: 'PageDown', shiftKey: false })).toBe(-5);
        expect(playheadSeekDelta({ key: 'ArrowDown', shiftKey: false })).toBe(-1);
        expect(playheadSeekDelta({ key: 'Home', shiftKey: false })).toBeNull();
    });

    it('picks Jimeng-style 1-2-5 ruler steps', () => {
        expect(resolveRulerSteps(12)).toEqual({ labelStep: 5, minorStep: 1 });
        expect(resolveRulerSteps(48)).toEqual({ labelStep: 1, minorStep: 0.5 });
        expect(resolveRulerSteps(379)).toEqual({ labelStep: 1, minorStep: 0.1 });
        expect(resolveRulerDuration(3.2, 3.2, 1)).toBe(4);
        expect(resolveRulerDuration(3, 10, 5)).toBe(10);
    });
});
