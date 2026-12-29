import type { DirectorTimeline } from './types';

export const collectKeyframeFrames = (
    timeline: DirectorTimeline,
    selectedObjectId: string | null,
): number[] => {
    const frames = new Set<number>();
    const includeCamera = (cameraId: string) => !selectedObjectId || cameraId === selectedObjectId;
    const includeObject = (objectId: string) => !selectedObjectId || objectId === selectedObjectId;
    for (const key of timeline.keyframes ?? []) {
        if (includeCamera(key.cameraId)) frames.add(Math.round(key.frame));
    }
    for (const key of timeline.objectKeyframes ?? []) {
        if (includeObject(key.objectId)) frames.add(Math.round(key.frame));
    }
    return [...frames].sort((left, right) => left - right);
};

export const jumpKeyframeFrame = (frames: number[], current: number, direction: -1 | 1): number | null => {
    if (frames.length === 0) return null;
    if (direction < 0) {
        for (let index = frames.length - 1; index >= 0; index -= 1) {
            if (frames[index] < current) return frames[index];
        }
        return null;
    }
    for (const frame of frames) {
        if (frame > current) return frame;
    }
    return null;
};
