import type { CameraKeyframe, ObjectKeyframe, SceneObject, Vec3 } from './types';

export const CAMERA_POSITION_COLOR = 0xf09f00;
export const CAMERA_TARGET_COLOR = 0xd94a55;

export const PATH_PALETTE = [
    0x7c83f7, 0x42a5f5, 0x26a69a, 0xab47bc, 0xef5350, 0xffa726, 0x66bb6a, 0xec407a,
];

export type SpatialPathKind = 'camera-position' | 'camera-target' | 'object-move';

export interface SpatialPathPolyline {
    id: string;
    kind: SpatialPathKind;
    subjectId: string;
    points: Vec3[];
    color: number;
}

export const fnv1a = (value: string) => {
    let hash = 0x811c9dc5;
    for (let i = 0; i < value.length; i += 1) {
        hash ^= value.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    return hash >>> 0;
};

export const resolvePathColor = (kind: SpatialPathKind, subjectId: string, explicitColor?: string) => {
    if (kind === 'camera-position') return CAMERA_POSITION_COLOR;
    if (kind === 'camera-target') return CAMERA_TARGET_COLOR;
    if (explicitColor) {
        const hex = explicitColor.trim().replace('#', '');
        if (/^[0-9a-fA-F]{6}$/.test(hex)) return Number.parseInt(hex, 16);
    }
    return PATH_PALETTE[fnv1a(subjectId) % PATH_PALETTE.length];
};

const uniquePoints = (points: Vec3[]) => {
    const next: Vec3[] = [];
    for (const point of points) {
        const prev = next[next.length - 1];
        if (!prev || Math.hypot(point[0] - prev[0], point[1] - prev[1], point[2] - prev[2]) > 0.002) {
            next.push(point);
        }
    }
    return next;
};

export const collectScenePaths = (opts: {
    cameraKeyframes: CameraKeyframe[];
    objectKeyframes?: ObjectKeyframe[];
    objects: SceneObject[];
    draft?: { cameraPoints?: Vec3[]; targetPoints?: Vec3[]; objectPoints?: Vec3[] } | null;
}): SpatialPathPolyline[] => {
    const paths: SpatialPathPolyline[] = [];
    const cameras = new Set(opts.cameraKeyframes.map((key) => key.cameraId));
    cameras.forEach((cameraId) => {
        const keys = opts.cameraKeyframes.filter((key) => key.cameraId === cameraId).sort((a, b) => a.frame - b.frame);
        const positions = uniquePoints(keys.map((key) => key.position));
        const targets = uniquePoints(keys.map((key) => key.lookAt));
        if (positions.length >= 2) {
            paths.push({
                id: `${cameraId}:position`,
                kind: 'camera-position',
                subjectId: cameraId,
                points: positions,
                color: CAMERA_POSITION_COLOR,
            });
        }
        if (targets.length >= 2) {
            paths.push({
                id: `${cameraId}:target`,
                kind: 'camera-target',
                subjectId: cameraId,
                points: targets,
                color: CAMERA_TARGET_COLOR,
            });
        }
    });
    const objectIds = new Set((opts.objectKeyframes ?? []).map((key) => key.objectId));
    objectIds.forEach((objectId) => {
        const keys = (opts.objectKeyframes ?? []).filter((key) => key.objectId === objectId).sort((a, b) => a.frame - b.frame);
        const points = uniquePoints(keys.map((key) => key.position));
        if (points.length < 2) return;
        const object = opts.objects.find((item) => item.id === objectId);
        paths.push({
            id: `${objectId}:move`,
            kind: 'object-move',
            subjectId: objectId,
            points,
            color: resolvePathColor('object-move', objectId, object?.labelColor ?? object?.color),
        });
    });
    if (opts.draft?.cameraPoints && opts.draft.cameraPoints.length >= 1) {
        paths.push({
            id: 'draft:camera',
            kind: 'camera-position',
            subjectId: 'draft',
            points: opts.draft.cameraPoints,
            color: CAMERA_POSITION_COLOR,
        });
    }
    if (opts.draft?.targetPoints && opts.draft.targetPoints.length >= 1) {
        paths.push({
            id: 'draft:target',
            kind: 'camera-target',
            subjectId: 'draft',
            points: opts.draft.targetPoints,
            color: CAMERA_TARGET_COLOR,
        });
    }
    if (opts.draft?.objectPoints && opts.draft.objectPoints.length >= 1) {
        paths.push({
            id: 'draft:object',
            kind: 'object-move',
            subjectId: 'draft',
            points: opts.draft.objectPoints,
            color: resolvePathColor('object-move', 'draft'),
        });
    }
    return paths;
};
