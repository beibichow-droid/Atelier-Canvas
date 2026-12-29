import type { CameraKeyframe, CameraMoveDirection, CameraMoveKind, CameraObject, ObjectKeyframe, Vec3 } from './types';

export const CAMERA_MOVE_PRESETS: Array<{ kind: CameraMoveKind; label: string; hint: string }> = [
    { kind: 'dolly_in', label: '推近', hint: '沿视线靠近主体' },
    { kind: 'dolly_out', label: '拉远', hint: '沿视线远离主体' },
    { kind: 'crane_up', label: '上升', hint: '升高机位俯看' },
    { kind: 'crane_down', label: '下降', hint: '降低机位靠近主体高度' },
    { kind: 'arc', label: '半弧', hint: '绕注视点扫半圈' },
];

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const len = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);
const norm = (v: Vec3): Vec3 => {
    const n = len(v);
    return n < 1e-6 ? [0, 0, 1] : [v[0] / n, v[1] / n, v[2] / n];
};
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => add(a, mul(sub(b, a), t));
const rotateY = (v: Vec3, rad: number): Vec3 => {
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
};

export const resolveMoveRange = (opts: {
    workAreaStart: number;
    workAreaEnd: number;
    playhead: number;
    fps: number;
    lastFrame: number;
}): { start: number; end: number } => {
    const last = Math.max(0, opts.lastFrame);
    const workStart = Math.max(0, Math.min(last, opts.workAreaStart));
    const workEnd = Math.max(workStart, Math.min(last, opts.workAreaEnd));
    const coversAll = workStart <= 0 && workEnd >= last;
    if (coversAll) {
        const start = Math.max(0, Math.min(last, Math.round(opts.playhead)));
        const end = Math.max(start + 1, Math.min(last, start + Math.max(2, Math.round(opts.fps * 2))));
        return { start, end };
    }
    return { start: workStart, end: Math.max(workStart + 1, workEnd) };
};

const sampleCountFor = (kind: CameraMoveKind) => (kind === 'arc' ? 9 : 2);

export const sampleCameraMove = (opts: {
    kind: CameraMoveKind;
    direction?: CameraMoveDirection;
    position: Vec3;
    lookAt: Vec3;
}): Array<{ position: Vec3; lookAt: Vec3 }> => {
    const { kind, position, lookAt } = opts;
    const direction = opts.direction;
    const offset = sub(position, lookAt);
    const distance = Math.max(0.35, len(offset));
    const along = norm(offset);
    const right = norm(rotateY([along[0], 0, along[2]], Math.PI / 2));
    const samples: number = sampleCountFor(kind);

    if (kind === 'dolly_in' || kind === 'dolly_out') {
        const scale = kind === 'dolly_in' ? 0.45 : 1.8;
        let endPos = add(lookAt, mul(along, distance * scale));
        if (direction === 'left') endPos = add(endPos, mul(right, -0.8));
        if (direction === 'right') endPos = add(endPos, mul(right, 0.8));
        if (direction === 'up') endPos = [endPos[0], endPos[1] + 0.6, endPos[2]];
        if (direction === 'down') endPos = [endPos[0], Math.max(0.2, endPos[1] - 0.6), endPos[2]];
        return [{ position, lookAt }, { position: endPos, lookAt }];
    }

    if (kind === 'crane_up' || kind === 'crane_down') {
        const delta = kind === 'crane_up' ? 2.4 : -2.4;
        const endY = Math.max(0.25, position[1] + delta);
        const followLook = direction !== 'up' && direction !== 'down' ? lookAt[1] : Math.max(0.2, lookAt[1] + delta * 0.35);
        return [
            { position, lookAt },
            { position: [position[0], endY, position[2]], lookAt: [lookAt[0], followLook, lookAt[2]] },
        ];
    }

    const clockwise = direction !== 'counterclockwise';
    const sweep = (clockwise ? -1 : 1) * Math.PI;
    return Array.from({ length: samples }, (_, index) => {
        const t = samples === 1 ? 1 : index / (samples - 1);
        return {
            position: add(lookAt, rotateY(offset, sweep * t)),
            lookAt,
        };
    });
};

export const bakeCameraMoveKeyframes = (opts: {
    camera: CameraObject;
    kind: CameraMoveKind;
    direction?: CameraMoveDirection;
    lookAt: Vec3;
    startFrame: number;
    endFrame: number;
    makeId?: () => string;
}): CameraKeyframe[] => {
    const poses = sampleCameraMove({
        kind: opts.kind,
        direction: opts.direction,
        position: opts.camera.position,
        lookAt: opts.lookAt,
    });
    const start = Math.max(0, Math.round(opts.startFrame));
    const end = Math.max(start + 1, Math.round(opts.endFrame));
    const last = poses.length - 1;
    return poses.map((pose, index) => {
        const t = last <= 0 ? 1 : index / last;
        const frame = Math.round(start + (end - start) * t);
        return {
            id: opts.makeId?.() ?? `kf-move-${opts.camera.id}-${frame}-${index}`,
            frame,
            cameraId: opts.camera.id,
            position: pose.position,
            lookAt: pose.lookAt,
            fov: opts.camera.fov,
            channels: ['position', 'lookAt'] as CameraKeyframe['channels'],
        };
    });
};

export const replaceCameraKeysInRange = (
    existing: CameraKeyframe[],
    cameraId: string,
    startFrame: number,
    endFrame: number,
    incoming: CameraKeyframe[],
): CameraKeyframe[] => {
    const start = Math.min(startFrame, endFrame);
    const end = Math.max(startFrame, endFrame);
    const kept = existing.filter((key) => key.cameraId !== cameraId || key.frame < start || key.frame > end);
    return [...kept, ...incoming].sort((a, b) => a.frame - b.frame || a.id.localeCompare(b.id));
};

export const samplePolyline = (points: Vec3[], t: number): Vec3 => {
    if (points.length === 0) return [0, 0, 0];
    if (points.length === 1 || t <= 0) return points[0];
    if (t >= 1) return points[points.length - 1];
    const distances = [0];
    for (let i = 1; i < points.length; i += 1) {
        distances.push(distances[i - 1] + Math.max(1e-4, len(sub(points[i], points[i - 1]))));
    }
    const total = distances[distances.length - 1];
    const target = total * t;
    for (let i = 1; i < points.length; i += 1) {
        if (target <= distances[i]) {
            const span = distances[i] - distances[i - 1];
            const local = span < 1e-6 ? 1 : (target - distances[i - 1]) / span;
            return lerp(points[i - 1], points[i], local);
        }
    }
    return points[points.length - 1];
};

export const bakePathKeyframes = (opts: {
    cameraId: string;
    fov: number;
    startFrame: number;
    endFrame: number;
    cameraPoints: Vec3[];
    targetPoints: Vec3[];
    fallbackPosition: Vec3;
    fallbackLookAt: Vec3;
    makeId?: () => string;
}): CameraKeyframe[] => {
    const start = Math.max(0, Math.round(opts.startFrame));
    const end = Math.max(start + 1, Math.round(opts.endFrame));
    const count = Math.max(2, Math.min(24, end - start + 1));
    const cameraPoints = opts.cameraPoints.length ? opts.cameraPoints : [opts.fallbackPosition];
    const targetPoints = opts.targetPoints.length ? opts.targetPoints : [opts.fallbackLookAt];
    return Array.from({ length: count }, (_, index) => {
        const t = count === 1 ? 1 : index / (count - 1);
        const frame = Math.round(start + (end - start) * t);
        return {
            id: opts.makeId?.() ?? `kf-path-${opts.cameraId}-${frame}-${index}`,
            frame,
            cameraId: opts.cameraId,
            position: samplePolyline(cameraPoints, t),
            lookAt: samplePolyline(targetPoints, t),
            fov: opts.fov,
            channels: ['position', 'lookAt'] as CameraKeyframe['channels'],
        };
    });
};

export const replaceObjectKeysInRange = (
    existing: ObjectKeyframe[],
    objectId: string,
    startFrame: number,
    endFrame: number,
    incoming: ObjectKeyframe[],
): ObjectKeyframe[] => {
    const start = Math.min(startFrame, endFrame);
    const end = Math.max(startFrame, endFrame);
    const kept = existing.filter((key) => key.objectId !== objectId || key.frame < start || key.frame > end);
    return [...kept, ...incoming].sort((a, b) => a.frame - b.frame || a.id.localeCompare(b.id));
};

export const bakeObjectPathKeyframes = (opts: {
    objectId: string;
    points: Vec3[];
    rotation: Vec3;
    scale: Vec3;
    startFrame: number;
    endFrame: number;
    makeId?: () => string;
}): ObjectKeyframe[] => {
    const start = Math.max(0, Math.round(opts.startFrame));
    const end = Math.max(start + 1, Math.round(opts.endFrame));
    const count = Math.max(opts.points.length, Math.min(24, end - start + 1));
    const points = opts.points.length ? opts.points : [[0, 0, 0] as Vec3];
    return Array.from({ length: count }, (_, index) => {
        const t = count === 1 ? 1 : index / (count - 1);
        const frame = Math.round(start + (end - start) * t);
        return {
            id: opts.makeId?.() ?? `kf-opath-${opts.objectId}-${frame}-${index}`,
            frame,
            objectId: opts.objectId,
            position: samplePolyline(points, t),
            rotation: opts.rotation,
            scale: opts.scale,
            channels: ['position'] as ObjectKeyframe['channels'],
        };
    });
};
