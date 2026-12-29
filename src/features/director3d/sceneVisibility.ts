import type { CameraObject, LayerClip, SceneObject } from './types';

export const isObjectMarkedVisible = (object: SceneObject): boolean => object.visible !== false;

export const layerInFrame = (object: SceneObject) => Math.max(0, object.inFrame ?? 0);

export const layerOutFrame = (object: SceneObject, totalFrames: number) => {
    const fallback = Math.max(1, totalFrames);
    const out = object.outFrame;
    if (typeof out !== 'number' || !Number.isFinite(out)) return fallback;
    return Math.max(layerInFrame(object) + 1, Math.min(fallback, Math.round(out)));
};

export const objectClips = (object: SceneObject, totalFrames: number): LayerClip[] => {
    if (object.clips?.length) {
        return object.clips
            .map((clip) => {
                const inFrame = Math.max(0, Math.round(clip.inFrame));
                return {
                    id: clip.id,
                    inFrame,
                    outFrame: Math.max(inFrame + 1, Math.min(totalFrames, Math.round(clip.outFrame))),
                };
            })
            .sort((a, b) => a.inFrame - b.inFrame);
    }
    return [{ id: `${object.id}-clip`, inFrame: layerInFrame(object), outFrame: layerOutFrame(object, totalFrames) }];
};

export const splitClipsAt = (clips: LayerClip[], frame: number): LayerClip[] | null => {
    const index = clips.findIndex((clip) => frame > clip.inFrame && frame < clip.outFrame);
    if (index < 0) return null;
    const clip = clips[index];
    const right: LayerClip = {
        id: `clip-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        inFrame: frame,
        outFrame: clip.outFrame,
    };
    return [...clips.slice(0, index), { ...clip, outFrame: frame }, right, ...clips.slice(index + 1)];
};

export const isObjectActiveAtFrame = (object: SceneObject, frame: number, totalFrames: number) => (
    objectClips(object, totalFrames).some((clip) => frame >= clip.inFrame && frame < clip.outFrame)
);

/** 时间轴上当前帧正在覆盖的机位（列表越靠上优先级越高，与 AE 图层一致）；空隙则沿用上一段。 */
export const cameraAtFrame = (
    objects: SceneObject[],
    frame: number,
    totalFrames: number,
): CameraObject | null => {
    const cameras = objects.filter((item): item is CameraObject => item.kind === 'camera' && item.visible !== false);
    const covering = cameras.find((item) => isObjectActiveAtFrame(item, frame, totalFrames));
    if (covering) return covering;
    let held: CameraObject | null = null;
    for (const camera of cameras) {
        if (layerOutFrame(camera, totalFrames) <= frame) held = camera;
    }
    return held;
};

export const isObjectVisibleInScene = (
    object: SceneObject,
    objectsById: Map<string, SceneObject>,
): boolean => {
    if (!isObjectMarkedVisible(object)) return false;
    if (object.kind === 'character' && object.parentCrowdId) {
        const parent = objectsById.get(object.parentCrowdId);
        if (parent && !isObjectMarkedVisible(parent)) return false;
    }
    return true;
};

/** 隔离显示：只保留所选物体（群众则含成员） */
export const isObjectInIsolateSet = (
    object: SceneObject,
    isolatedId: string | null,
    objectsById: Map<string, SceneObject>,
): boolean => {
    if (!isolatedId) return true;
    if (object.id === isolatedId) return true;
    if (object.kind === 'character' && object.parentCrowdId === isolatedId) return true;
    const isolated = objectsById.get(isolatedId);
    if (isolated?.kind === 'crowd' && isolated.childrenIds.includes(object.id)) return true;
    return false;
};
