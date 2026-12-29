import { describe, expect, it } from 'vitest';
import { defaultDirectorScene } from '../director3d/directorAgentScene';
import { applyPrevisAgentReply } from './previsAgentProtocol';
import { applyShotEdge, buildShotSegments, formatTimecode, rulerStepSeconds, segmentAtFrame, thumbnailFrames, timelineOf, totalFramesOf } from './previsTimelineModel';

describe('previs timeline model', () => {
    it('covers the whole timeline with the default camera', () => {
        const scene = defaultDirectorScene();
        const total = totalFramesOf(timelineOf(scene));
        const segments = buildShotSegments(scene.objects, total);
        expect(segments).toHaveLength(1);
        expect(segments[0]).toMatchObject({ startFrame: 0, endFrame: total });
    });

    it('splits planned shots in playback order', () => {
        const scene = applyPrevisAgentReply(JSON.stringify({ cameraPlans: [
            { name: 'A', position: [6, 2, 6], lookAt: [0, 1, 0], segments: [{ kind: 'hold', durationSeconds: 3 }] },
            { name: 'B', position: [-6, 2, 6], lookAt: [0, 1, 0], segments: [{ kind: 'hold', durationSeconds: 2 }] },
        ] }), defaultDirectorScene()).scene;
        const total = totalFramesOf(timelineOf(scene));
        const segments = buildShotSegments(scene.objects, total);
        expect(segments.slice(0, 2).map(s => [s.name, s.startFrame, s.endFrame])).toEqual([['A', 0, 72], ['B', 72, 120]]);
        expect(segmentAtFrame(segments, 80)?.name).toBe('B');
    });

    it('rolls the cut between two shots and trims the last shot', () => {
        const scene = applyPrevisAgentReply(JSON.stringify({ cameraPlans: [
            { name: 'A', position: [6, 2, 6], lookAt: [0, 1, 0], segments: [{ kind: 'hold', durationSeconds: 3 }] },
            { name: 'B', position: [-6, 2, 6], lookAt: [0, 1, 0], segments: [{ kind: 'hold', durationSeconds: 2 }] },
        ] }), defaultDirectorScene()).scene;
        const segs = (s: typeof scene) => buildShotSegments(s.objects, totalFramesOf(timelineOf(s))).map(x => [x.name, x.startFrame, x.endFrame]);
        const before = buildShotSegments(scene.objects, totalFramesOf(timelineOf(scene)));
        const rolled = applyShotEdge(scene, before, 1, 'start', 48);
        expect(segs(rolled)).toEqual([['A', 0, 48], ['B', 48, 120]]);
        const trimmed = applyShotEdge(scene, before, 1, 'end', 96);
        expect(segs(trimmed)).toEqual([['A', 0, 72], ['B', 72, 96]]);
        expect(timelineOf(trimmed).durationSeconds).toBe(4);
        // 切点不会把相邻镜头挤到 6 帧以下
        expect(segs(applyShotEdge(scene, before, 1, 'start', 1))[0]).toEqual(['A', 0, 6]);
    });

    it('samples thumbnails, ruler steps and timecodes', () => {
        expect(thumbnailFrames({ key: 'k', cameraId: 'c', name: 'n', startFrame: 0, endFrame: 96, index: 0 }, 400)).toEqual([12, 36, 60, 84]);
        expect(thumbnailFrames({ key: 'k', cameraId: 'c', name: 'n', startFrame: 10, endFrame: 11, index: 0 }, 20)).toEqual([10]);
        expect(rulerStepSeconds(64)).toBe(1);
        expect(rulerStepSeconds(20)).toBe(5);
        expect(formatTimecode(24 * 75, 24)).toBe('01:15');
    });
});
