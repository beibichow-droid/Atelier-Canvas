import { describe, expect, it } from 'vitest';
import { bakeCameraMoveKeyframes, bakeObjectPathKeyframes, replaceCameraKeysInRange, resolveMoveRange, sampleCameraMove, samplePolyline } from './cameraMovePresets';
import type { CameraKeyframe, CameraObject } from './types';

const camera = (patch: Partial<CameraObject> = {}): CameraObject => ({
    id: 'cam-1',
    kind: 'camera',
    name: '机位 1',
    position: [0, 2, 4],
    rotation: [0, 0, 0],
    color: '#fff',
    lookAt: [0, 1, 0],
    fov: 45,
    screenshots: [],
    ...patch,
});

describe('sampleCameraMove', () => {
    it('dolly in shortens the look-at distance', () => {
        const [start, end] = sampleCameraMove({ kind: 'dolly_in', position: [0, 2, 4], lookAt: [0, 1, 0] });
        const startDist = Math.hypot(start.position[0], start.position[1] - 1, start.position[2]);
        const endDist = Math.hypot(end.position[0], end.position[1] - 1, end.position[2]);
        expect(endDist).toBeLessThan(startDist);
        expect(end.lookAt).toEqual([0, 1, 0]);
    });

    it('arc ends opposite the start around the look-at', () => {
        const poses = sampleCameraMove({ kind: 'arc', direction: 'clockwise', position: [0, 2, 4], lookAt: [0, 1, 0] });
        expect(poses).toHaveLength(9);
        const end = poses[poses.length - 1].position;
        expect(end[0]).toBeCloseTo(0, 5);
        expect(end[2]).toBeCloseTo(-4, 5);
    });
});

describe('replaceCameraKeysInRange', () => {
    it('replaces only the selected camera keys inside the range', () => {
        const existing: CameraKeyframe[] = [
            { id: 'a', frame: 0, cameraId: 'cam-1', position: [0, 0, 0], lookAt: [0, 0, 0], fov: 45 },
            { id: 'b', frame: 12, cameraId: 'cam-1', position: [1, 0, 0], lookAt: [0, 0, 0], fov: 45 },
            { id: 'c', frame: 24, cameraId: 'cam-1', position: [2, 0, 0], lookAt: [0, 0, 0], fov: 45 },
            { id: 'd', frame: 12, cameraId: 'cam-2', position: [9, 0, 0], lookAt: [0, 0, 0], fov: 40 },
        ];
        const incoming: CameraKeyframe[] = [
            { id: 'n1', frame: 8, cameraId: 'cam-1', position: [0, 1, 0], lookAt: [0, 1, 0], fov: 45 },
            { id: 'n2', frame: 16, cameraId: 'cam-1', position: [0, 2, 0], lookAt: [0, 1, 0], fov: 45 },
        ];
        const next = replaceCameraKeysInRange(existing, 'cam-1', 8, 20, incoming);
        expect(next.map((key) => key.id)).toEqual(['a', 'n1', 'd', 'n2', 'c']);
    });
});

describe('resolveMoveRange', () => {
    it('uses playhead plus two seconds when work area covers the whole clip', () => {
        expect(resolveMoveRange({ workAreaStart: 0, workAreaEnd: 359, playhead: 24, fps: 24, lastFrame: 359 }))
            .toEqual({ start: 24, end: 72 });
    });

    it('keeps a custom work area', () => {
        expect(resolveMoveRange({ workAreaStart: 10, workAreaEnd: 40, playhead: 0, fps: 24, lastFrame: 359 }))
            .toEqual({ start: 10, end: 40 });
    });
});

describe('bakeCameraMoveKeyframes', () => {
    it('writes two linear keys and nine arc keys', () => {
        const linear = bakeCameraMoveKeyframes({
            camera: camera(),
            kind: 'dolly_in',
            lookAt: [0, 1, 0],
            startFrame: 0,
            endFrame: 48,
            makeId: () => 'id',
        });
        expect(linear).toHaveLength(2);
        expect(linear[0].frame).toBe(0);
        expect(linear[1].frame).toBe(48);
        const arc = bakeCameraMoveKeyframes({
            camera: camera(),
            kind: 'arc',
            lookAt: [0, 1, 0],
            startFrame: 0,
            endFrame: 48,
        });
        expect(arc).toHaveLength(9);
    });
});

describe('samplePolyline', () => {
    it('interpolates along arc length', () => {
        const mid = samplePolyline([[0, 0, 0], [2, 0, 0], [2, 0, 2]], 0.5);
        expect(mid[0]).toBeCloseTo(2);
        expect(mid[2]).toBeCloseTo(0);
    });
});

describe('bakeObjectPathKeyframes', () => {
    it('writes position keys along the polyline', () => {
        const keys = bakeObjectPathKeyframes({
            objectId: 'car-1',
            points: [[0, 0, 0], [4, 0, 0]],
            rotation: [0, 0, 0],
            scale: [1, 1, 1],
            startFrame: 0,
            endFrame: 10,
        });
        expect(keys[0].position).toEqual([0, 0, 0]);
        expect(keys[keys.length - 1].position[0]).toBeCloseTo(4);
        expect(keys.every((key) => key.channels?.includes('position'))).toBe(true);
    });
});
