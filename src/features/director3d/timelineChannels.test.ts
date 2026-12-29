import { describe, expect, it } from 'vitest';
import { orbitLerpPosition, sampleCameraChannel, sampleDirectedCamera, sampleObjectChannel } from './timelineChannels';
import type { CameraObject, CharacterObject, DirectorTimeline, SceneObject } from './types';

const timeline = (partial: Partial<DirectorTimeline> = {}): DirectorTimeline => ({
    fps: 24,
    durationSeconds: 4,
    loop: false,
    interpolation: 'linear',
    keyframes: [],
    objectKeyframes: [],
    ...partial,
});

const camera = (partial: Partial<CameraObject> = {}): CameraObject => ({
    id: 'cam',
    name: '机位 1',
    kind: 'camera',
    position: [0, 1.6, 4],
    rotation: [0, 0, 0],
    color: '#88c',
    lookAt: [0, 1.15, 0],
    fov: 45,
    screenshots: [],
    followTargetId: null,
    lookAtMode: 'coordinate',
    lookAtTargetId: null,
    ...partial,
});

const character = (partial: Partial<CharacterObject> = {}): CharacterObject => ({
    id: 'char',
    name: '角色',
    kind: 'character',
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    color: '#fc0',
    pose: 'stand',
    scale: [1, 1, 1],
    ...partial,
});

const dist = (a: [number, number, number], b: [number, number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('orbitLerpPosition', () => {
    it('orbits around the look-at instead of cutting through it', () => {
        const look: [number, number, number] = [0, 1, 0];
        const front: [number, number, number] = [0, 1, 4];
        const side: [number, number, number] = [4, 1, 0];
        const mid = orbitLerpPosition(front, side, look, look, 0.5);
        const chord: [number, number, number] = [2, 1, 2];
        expect(dist(mid, look)).toBeGreaterThan(3.2);
        expect(dist(mid, chord)).toBeGreaterThan(0.8);
        expect(mid[0]).toBeGreaterThan(2);
        expect(mid[2]).toBeGreaterThan(2);
    });

    it('takes the short yaw arc from +Z to -X', () => {
        const look: [number, number, number] = [0, 1, 0];
        const mid = orbitLerpPosition([0, 1, 4], [-4, 1, 0], look, look, 0.5);
        expect(mid[0]).toBeLessThan(-1);
        expect(mid[2]).toBeGreaterThan(1);
    });
});

describe('sampleCameraChannel orbit', () => {
    it('reconstructs an orbit between a low foot shot and a front shot', () => {
        const tl = timeline({
            keyframes: [
                { id: 'a', frame: 0, cameraId: 'cam', position: [0, 0.3, 2.4], lookAt: [0, 0.15, 0], fov: 40, channels: ['position', 'lookAt', 'fov'] },
                { id: 'b', frame: 24, cameraId: 'cam', position: [2.8, 1.6, 2.8], lookAt: [0, 1.4, 0], fov: 40, channels: ['position', 'lookAt', 'fov'] },
            ],
        });
        const mid = sampleCameraChannel(tl, 'cam', 12);
        expect(mid?.position).toBeTruthy();
        const pos = mid!.position!;
        const look = mid!.lookAt!;
        expect(dist(pos, look)).toBeGreaterThan(2.2);
        expect(pos[0]).toBeGreaterThan(0.6);
        expect(pos[2]).toBeGreaterThan(1.4);
        const cartesianMid: [number, number, number] = [1.4, 0.95, 2.6];
        expect(dist(pos, cartesianMid)).toBeGreaterThan(0.15);
    });

    it('turns with the orbit instead of keeping a fixed view direction', () => {
        const look: [number, number, number] = [0, 1, 0];
        const tl = timeline({
            keyframes: [
                { id: 'a', frame: 0, cameraId: 'cam', position: [0, 1, 4], lookAt: look, fov: 40, channels: ['position', 'lookAt'] },
                { id: 'b', frame: 24, cameraId: 'cam', position: [0, 1, -4], lookAt: look, fov: 40, channels: ['position', 'lookAt'] },
            ],
        });
        const mid = sampleCameraChannel(tl, 'cam', 12);
        expect(mid?.position).toBeTruthy();
        expect(mid?.lookAt).toBeTruthy();
        expect(dist(mid!.lookAt!, look)).toBeLessThan(0.25);
        const pos = mid!.position!;
        const aim = [mid!.lookAt![0] - pos[0], mid!.lookAt![1] - pos[1], mid!.lookAt![2] - pos[2]] as [number, number, number];
        const toSubject = [look[0] - pos[0], look[1] - pos[1], look[2] - pos[2]] as [number, number, number];
        const nAim = Math.hypot(...aim);
        const nSub = Math.hypot(...toSubject);
        const dot = (aim[0] * toSubject[0] + aim[1] * toSubject[1] + aim[2] * toSubject[2]) / (nAim * nSub);
        expect(dot).toBeGreaterThan(0.9);
    });
});

describe('sampleObjectChannel opacity', () => {
    it('interpolates the AE-style opacity channel independently', () => {
        const tl = timeline({
            objectKeyframes: [
                { id: 'a', frame: 0, objectId: 'char', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], opacity: 1, channels: ['opacity'] },
                { id: 'b', frame: 24, objectId: 'char', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], opacity: 0, channels: ['opacity'] },
            ],
        });
        const mid = sampleObjectChannel(tl, 'char', 12);
        expect(mid?.opacity).toBeCloseTo(0.5, 3);
        expect(mid?.position).toBeNull();
    });
});

describe('sampleDirectedCamera follow', () => {
    it('keeps the camera offset when the character walks during playback', () => {
        const cam = camera({
            followTargetId: 'char',
            position: [0, 1.6, 4],
            lookAt: [0, 1.15, 0],
        });
        const char = character();
        const tl = timeline({
            keyframes: [
                { id: 'a', frame: 0, cameraId: 'cam', position: [0, 1.6, 4], lookAt: [0, 1.15, 0], fov: 45, channels: ['position', 'lookAt', 'fov'] },
                { id: 'b', frame: 24, cameraId: 'cam', position: [0, 1.6, 4], lookAt: [0, 1.15, 0], fov: 45, channels: ['position', 'lookAt', 'fov'] },
            ],
            objectKeyframes: [
                { id: 'c', frame: 0, objectId: 'char', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], channels: ['position'] },
                { id: 'd', frame: 24, objectId: 'char', position: [6, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], channels: ['position'] },
            ],
        });
        const mid = sampleDirectedCamera(tl, cam, [cam, char], 12);
        expect(mid.position[0]).toBeCloseTo(3, 1);
        expect(mid.position[2]).toBeCloseTo(4, 1);
        expect(mid.lookAt[0]).toBeCloseTo(3, 1);
    });

    it('orbits in character space so a yaw turn keeps the camera in front', () => {
        const cam = camera({ followTargetId: 'char' });
        const char = character();
        const tl = timeline({
            keyframes: [
                { id: 'a', frame: 0, cameraId: 'cam', position: [0, 1.6, 4], lookAt: [0, 1.15, 0], fov: 45, channels: ['position', 'lookAt', 'fov'] },
                { id: 'b', frame: 24, cameraId: 'cam', position: [0, 1.6, 4], lookAt: [0, 1.15, 0], fov: 45, channels: ['position', 'lookAt', 'fov'] },
            ],
            objectKeyframes: [
                { id: 'c', frame: 0, objectId: 'char', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], channels: ['rotation'] },
                { id: 'd', frame: 24, objectId: 'char', position: [0, 0, 0], rotation: [0, 90, 0], scale: [1, 1, 1], channels: ['rotation'] },
            ],
        });
        const end = sampleDirectedCamera(tl, cam, [cam, char], 24);
        expect(end.position[0]).toBeCloseTo(4, 1);
        expect(end.position[2]).toBeCloseTo(0, 1);
        expect(end.lookAt[0]).toBeCloseTo(0, 1);
        expect(end.lookAt[1]).toBeCloseTo(1.15, 1);
    });

    it('keeps a face look-at offset instead of snapping to the character root', () => {
        const cam = camera({
            lookAtMode: 'target',
            lookAtTargetId: 'char',
            position: [0, 1.6, 4],
            lookAt: [0, 1.45, 0],
        });
        const char = character();
        const tl = timeline({
            objectKeyframes: [
                { id: 'c', frame: 0, objectId: 'char', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], channels: ['position'] },
                { id: 'd', frame: 24, objectId: 'char', position: [4, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], channels: ['position'] },
            ],
        });
        const mid = sampleDirectedCamera(tl, cam, [cam, char], 12);
        expect(mid.lookAt[0]).toBeCloseTo(2, 1);
        expect(mid.lookAt[1]).toBeCloseTo(1.45, 1);
        expect(mid.position[0]).toBeCloseTo(0, 1);
    });

    it('attaches a feet-to-front orbit onto a walking character', () => {
        const cam = camera({ followTargetId: 'char' });
        const char = character();
        const tl = timeline({
            interpolation: 'linear',
            keyframes: [
                { id: 'a', frame: 0, cameraId: 'cam', position: [0, 0.3, 2.4], lookAt: [0, 0.15, 0], fov: 40, channels: ['position', 'lookAt', 'fov'] },
                { id: 'b', frame: 24, cameraId: 'cam', position: [2.8, 1.6, 2.8], lookAt: [0, 1.4, 0], fov: 40, channels: ['position', 'lookAt', 'fov'] },
            ],
            objectKeyframes: [
                { id: 'c', frame: 0, objectId: 'char', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], channels: ['position'] },
                { id: 'd', frame: 24, objectId: 'char', position: [6, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], channels: ['position'] },
            ],
        });
        const mid = sampleDirectedCamera(tl, cam, [cam, char], 12);
        expect(mid.lookAt[0]).toBeGreaterThan(2);
        expect(mid.position[0]).toBeGreaterThan(mid.lookAt[0]);
        expect(dist(mid.position, mid.lookAt)).toBeGreaterThan(2.2);
    });
});
