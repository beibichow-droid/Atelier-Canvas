import { describe, expect, it } from 'vitest';
import { collectKeyframeFrames, jumpKeyframeFrame } from './playheadJump';
import type { DirectorTimeline } from './types';

const timeline = (partial: Partial<DirectorTimeline> = {}): DirectorTimeline => ({
    fps: 24,
    durationSeconds: 4,
    loop: false,
    keyframes: [],
    objectKeyframes: [],
    ...partial,
});

describe('collectKeyframeFrames', () => {
    it('collects unique sorted frames across camera and object keys', () => {
        const frames = collectKeyframeFrames(timeline({
            keyframes: [
                { id: 'a', frame: 12, cameraId: 'cam', position: [0, 0, 0], lookAt: [0, 0, 0], fov: 45 },
                { id: 'b', frame: 0, cameraId: 'cam', position: [0, 0, 0], lookAt: [0, 0, 0], fov: 45 },
            ],
            objectKeyframes: [
                { id: 'c', frame: 12, objectId: 'char', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
                { id: 'd', frame: 8, objectId: 'char', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] },
            ],
        }), null);
        expect(frames).toEqual([0, 8, 12]);
    });

    it('filters to the selected object', () => {
        const frames = collectKeyframeFrames(timeline({
            keyframes: [{ id: 'a', frame: 3, cameraId: 'cam', position: [0, 0, 0], lookAt: [0, 0, 0], fov: 45 }],
            objectKeyframes: [{ id: 'b', frame: 9, objectId: 'char', position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }],
        }), 'char');
        expect(frames).toEqual([9]);
    });
});

describe('jumpKeyframeFrame', () => {
    it('jumps to previous and next frames', () => {
        expect(jumpKeyframeFrame([0, 8, 12], 8, -1)).toBe(0);
        expect(jumpKeyframeFrame([0, 8, 12], 8, 1)).toBe(12);
    });

    it('returns null at the ends', () => {
        expect(jumpKeyframeFrame([0, 8], 0, -1)).toBeNull();
        expect(jumpKeyframeFrame([0, 8], 8, 1)).toBeNull();
        expect(jumpKeyframeFrame([], 4, 1)).toBeNull();
    });
});
