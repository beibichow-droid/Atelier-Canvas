import type {
    CameraKeyframe,
    CameraKeyframeChannel,
    CameraObject,
    CharacterObject,
    CharacterPoseAdjust,
    DirectorTimeline,
    ObjectKeyframe,
    ObjectKeyframeChannel,
    PosePreset,
    SceneObject,
    TimelineInterpolation,
    Vec3,
} from './types';
import { isLocomotionPose } from './posePresets';

export const CAMERA_CHANNELS: CameraKeyframeChannel[] = ['position', 'lookAt', 'fov'];
export const OBJECT_CHANNELS: ObjectKeyframeChannel[] = ['position', 'rotation', 'scale', 'opacity'];

export const cameraChannelsOf = (kf: CameraKeyframe): CameraKeyframeChannel[] => (
    kf.channels ? kf.channels : CAMERA_CHANNELS
);

export const objectChannelsOf = (kf: ObjectKeyframe): ObjectKeyframeChannel[] => {
    if (kf.channels) return kf.channels;
    const base: ObjectKeyframeChannel[] = ['position', 'rotation', 'scale'];
    if (kf.pose || kf.poseAdjust || kf.bonePoses) base.push('pose');
    return base;
};

export const isCameraChannelOn = (timeline: DirectorTimeline, cameraId: string, channel: CameraKeyframeChannel) => (
    (timeline.keyframes ?? []).some((kf) => kf.cameraId === cameraId && cameraChannelsOf(kf).includes(channel))
);

export const isObjectChannelOn = (timeline: DirectorTimeline, objectId: string, channel: ObjectKeyframeChannel) => (
    (timeline.objectKeyframes ?? []).some((kf) => kf.objectId === objectId && objectChannelsOf(kf).includes(channel))
);

const ease = (v: number, mode?: TimelineInterpolation) => (mode === 'smooth' ? v * v * (3 - 2 * v) : mode === 'hold' ? 0 : v);

const DEG = Math.PI / 180;

const lerpVec = (a: Vec3, b: Vec3, t: number): Vec3 => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
];

const addVec = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const subVec = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const lenVec = (v: Vec3) => Math.hypot(v[0], v[1], v[2]);

const rotateY = (v: Vec3, yawRad: number): Vec3 => {
    const c = Math.cos(yawRad);
    const s = Math.sin(yawRad);
    return [v[0] * c + v[2] * s, v[1], -v[0] * s + v[2] * c];
};

const toLocalOffset = (world: Vec3, yawDeg: number): Vec3 => rotateY(world, -yawDeg * DEG);
const toWorldOffset = (local: Vec3, yawDeg: number): Vec3 => rotateY(local, yawDeg * DEG);

type OrbitSpherical = { radius: number; yaw: number; pitch: number };

const toSpherical = (pos: Vec3, center: Vec3): OrbitSpherical => {
    const d = subVec(pos, center);
    const radius = lenVec(d);
    if (radius < 1e-6) return { radius: 0, yaw: 0, pitch: 0 };
    return {
        radius,
        yaw: Math.atan2(d[0], d[2]),
        pitch: Math.asin(Math.max(-1, Math.min(1, d[1] / radius))),
    };
};

const fromSpherical = (s: OrbitSpherical, center: Vec3): Vec3 => {
    const cp = Math.cos(s.pitch);
    return [
        center[0] + s.radius * Math.sin(s.yaw) * cp,
        center[1] + s.radius * Math.sin(s.pitch),
        center[2] + s.radius * Math.cos(s.yaw) * cp,
    ];
};

const lerpAngle = (a: number, b: number, t: number) => {
    let diff = (b - a) % (Math.PI * 2);
    if (diff > Math.PI) diff -= Math.PI * 2;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return a + diff * t;
};

/** 在注视点周围做球面插值，脚→正面这类运镜走环绕，而不是直线穿角色。 */
export const orbitLerpPosition = (posA: Vec3, posB: Vec3, lookA: Vec3, lookB: Vec3, t: number): Vec3 => {
    const look = lerpVec(lookA, lookB, t);
    const sa = toSpherical(posA, lookA);
    const sb = toSpherical(posB, lookB);
    if (sa.radius < 1e-4 || sb.radius < 1e-4) return lerpVec(posA, posB, t);
    if (Math.abs(sa.pitch) > 1.35 && Math.abs(sb.pitch) > 1.35) return lerpVec(posA, posB, t);
    return fromSpherical({
        radius: sa.radius + (sb.radius - sa.radius) * t,
        yaw: lerpAngle(sa.yaw, sb.yaw, t),
        pitch: sa.pitch + (sb.pitch - sa.pitch) * t,
    }, look);
};

const samplePair = <T extends { frame: number }>(kfs: T[], frameVal: number) => {
    if (kfs.length === 0) return null;
    const sorted = [...kfs].sort((a, b) => a.frame - b.frame);
    const before = sorted.filter((k) => k.frame <= frameVal);
    const after = sorted.filter((k) => k.frame >= frameVal);
    return { prev: before[before.length - 1], next: after[0] };
};

export const sampleCameraChannel = (timeline: DirectorTimeline, cameraId: string, frameVal: number) => {
    const kfs = (timeline.keyframes ?? []).filter((k) => k.cameraId === cameraId);
    if (kfs.length === 0) return null;
    const mode = timeline.interpolation;
    const mixLookAt = () => {
        const list = kfs.filter((k) => cameraChannelsOf(k).includes('lookAt'));
        const p = samplePair(list, frameVal);
        if (!p?.prev && !p?.next) return null;
        const a = p.prev ?? p.next!;
        const b = p.next ?? p.prev!;
        if (a.id === b.id || mode === 'hold' || a.frame === b.frame) return [...a.lookAt] as Vec3;
        const t = ease((frameVal - a.frame) / (b.frame - a.frame), mode);
        // 注视点跟位置环绕用同一套插值中心，避免方向 slerp 在大角度时锁死成固定朝向。
        return lerpVec(a.lookAt, b.lookAt, t);
    };
    const mixPosition = () => {
        const list = kfs.filter((k) => cameraChannelsOf(k).includes('position'));
        const p = samplePair(list, frameVal);
        if (!p?.prev && !p?.next) return null;
        const a = p.prev ?? p.next!;
        const b = p.next ?? p.prev!;
        if (a.id === b.id || mode === 'hold' || a.frame === b.frame) return [...a.position] as Vec3;
        const t = ease((frameVal - a.frame) / (b.frame - a.frame), mode);
        return orbitLerpPosition(a.position, b.position, a.lookAt, b.lookAt, t);
    };
    const fovList = kfs.filter((k) => cameraChannelsOf(k).includes('fov'));
    const fovPair = samplePair(fovList, frameVal);
    let fov: number | null = null;
    if (fovPair?.prev || fovPair?.next) {
        const a = fovPair.prev ?? fovPair.next!;
        const b = fovPair.next ?? fovPair.prev!;
        if (a.id === b.id || mode === 'hold' || a.frame === b.frame) fov = a.fov;
        else {
            const t = ease((frameVal - a.frame) / (b.frame - a.frame), mode);
            fov = a.fov + (b.fov - a.fov) * t;
        }
    }
    return {
        position: isCameraChannelOn(timeline, cameraId, 'position') ? mixPosition() : null,
        lookAt: isCameraChannelOn(timeline, cameraId, 'lookAt') ? mixLookAt() : null,
        fov: isCameraChannelOn(timeline, cameraId, 'fov') ? fov : null,
    };
};

export const objectTransformAt = (timeline: DirectorTimeline, objects: SceneObject[], objectId: string, frameVal: number) => {
    const obj = objects.find((item) => item.id === objectId);
    const sample = sampleObjectChannel(timeline, objectId, frameVal);
    return {
        position: (sample?.position ?? obj?.position ?? [0, 0, 0]) as Vec3,
        rotation: (sample?.rotation ?? obj?.rotation ?? [0, 0, 0]) as Vec3,
    };
};

const followBindFrame = (timeline: DirectorTimeline, cameraId: string) => {
    const frames = (timeline.keyframes ?? []).filter((k) => k.cameraId === cameraId).map((k) => k.frame);
    return frames.length ? Math.min(...frames) : 0;
};

const remapFollowedCamera = (
    timeline: DirectorTimeline,
    camera: CameraObject,
    objects: SceneObject[],
    frameVal: number,
    targetId: string,
    position: Vec3,
    lookAt: Vec3,
): { position: Vec3; lookAt: Vec3 } => {
    const targetNow = objectTransformAt(timeline, objects, targetId, frameVal);
    const bind = objectTransformAt(timeline, objects, targetId, followBindFrame(timeline, camera.id));
    const localPos = toLocalOffset(subVec(position, bind.position), bind.rotation[1]);
    const localLook = toLocalOffset(subVec(lookAt, bind.position), bind.rotation[1]);
    return {
        position: addVec(targetNow.position, toWorldOffset(localPos, targetNow.rotation[1])),
        lookAt: addVec(targetNow.position, toWorldOffset(localLook, targetNow.rotation[1])),
    };
};

/** 采样机位，并在设置了跟随/注视目标时把构图绑到角色当前帧。 */
export const sampleDirectedCamera = (
    timeline: DirectorTimeline,
    camera: CameraObject,
    objects: SceneObject[],
    frameVal: number,
): { position: Vec3; lookAt: Vec3; fov: number } => {
    const raw = sampleCameraChannel(timeline, camera.id, frameVal);
    let position = (raw?.position ?? camera.position) as Vec3;
    let lookAt = (raw?.lookAt ?? camera.lookAt) as Vec3;
    const fov = raw?.fov ?? camera.fov;
    const followId = camera.followTargetId || null;
    const lookId = camera.lookAtMode === 'target' ? (camera.lookAtTargetId || null) : null;

    if (followId && objects.some((item) => item.id === followId)) {
        const followed = remapFollowedCamera(timeline, camera, objects, frameVal, followId, position, lookAt);
        position = followed.position;
        lookAt = followed.lookAt;
    }

    if (lookId && lookId !== followId && objects.some((item) => item.id === lookId)) {
        const lookNow = objectTransformAt(timeline, objects, lookId, frameVal);
        const bind = objectTransformAt(timeline, objects, lookId, followBindFrame(timeline, camera.id));
        const rel = toLocalOffset(subVec(lookAt, bind.position), bind.rotation[1]);
        lookAt = addVec(lookNow.position, toWorldOffset(rel, lookNow.rotation[1]));
    }

    return { position, lookAt, fov };
};

const slerpBonePoses = (a?: Record<string, number[]>, b?: Record<string, number[]>, t = 0) => {
    if (!a && !b) return undefined;
    if (!b || t <= 0) return a ? { ...a } : undefined;
    if (!a || t >= 1) return { ...b };
    const out: Record<string, number[]> = { ...a };
    const names = new Set([...Object.keys(a), ...Object.keys(b)]);
    names.forEach((name) => {
        const qa = a[name] ?? b[name];
        const qb = b[name] ?? a[name];
        if (!qa || !qb) return;
        const ax = qa[0]; const ay = qa[1]; const az = qa[2]; const aw = qa[3];
        let bx = qb[0]; let by = qb[1]; let bz = qb[2]; let bw = qb[3];
        let dot = ax * bx + ay * by + az * bz + aw * bw;
        if (dot < 0) { bx = -bx; by = -by; bz = -bz; bw = -bw; dot = -dot; }
        if (dot > 0.9995) {
            out[name] = [ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t, aw + (bw - aw) * t];
            return;
        }
        const theta = Math.acos(Math.min(1, dot));
        const sin = Math.sin(theta);
        const w1 = Math.sin((1 - t) * theta) / sin;
        const w2 = Math.sin(t * theta) / sin;
        out[name] = [ax * w1 + bx * w2, ay * w1 + by * w2, az * w1 + bz * w2, aw * w1 + bw * w2];
    });
    return out;
};

export const sampleObjectChannel = (timeline: DirectorTimeline, objectId: string, frameVal: number) => {
    const kfs = (timeline.objectKeyframes ?? []).filter((k) => k.objectId === objectId);
    if (kfs.length === 0) return null;
    const mode = timeline.interpolation;
    const mixVec = (channel: 'position' | 'rotation' | 'scale', pick: (k: ObjectKeyframe) => Vec3) => {
        const list = kfs.filter((k) => objectChannelsOf(k).includes(channel));
        const p = samplePair(list, frameVal);
        if (!p?.prev && !p?.next) return null;
        const a = p.prev ?? p.next!;
        const b = p.next ?? p.prev!;
        if (a.id === b.id || mode === 'hold' || a.frame === b.frame) return [...pick(a)] as Vec3;
        const t = ease((frameVal - a.frame) / (b.frame - a.frame), mode);
        return lerpVec(pick(a), pick(b), t);
    };
    const poseList = kfs.filter((k) => objectChannelsOf(k).includes('pose'));
    const posePair = samplePair(poseList, frameVal);
    let pose: PosePreset | undefined;
    let poseAdjust: CharacterPoseAdjust | undefined;
    let bonePoses: Record<string, number[]> | undefined;
    if (posePair?.prev || posePair?.next) {
        const a = posePair.prev ?? posePair.next!;
        const b = posePair.next ?? posePair.prev!;
        const holdPose = a.id === b.id || mode === 'hold' || a.frame === b.frame
            || isLocomotionPose(a.pose) || isLocomotionPose(b.pose);
        if (holdPose) {
            pose = a.pose;
            poseAdjust = a.poseAdjust;
            bonePoses = a.bonePoses;
        } else {
            const t = ease((frameVal - a.frame) / (b.frame - a.frame), mode);
            pose = t < 0.5 ? a.pose : b.pose;
            poseAdjust = t < 0.5 ? a.poseAdjust : b.poseAdjust;
            bonePoses = slerpBonePoses(a.bonePoses, b.bonePoses, t);
        }
    }
    return {
        position: isObjectChannelOn(timeline, objectId, 'position') ? mixVec('position', (k) => k.position) : null,
        rotation: isObjectChannelOn(timeline, objectId, 'rotation') ? mixVec('rotation', (k) => k.rotation) : null,
        scale: isObjectChannelOn(timeline, objectId, 'scale') ? mixVec('scale', (k) => k.scale) : null,
        opacity: (() => {
            if (!isObjectChannelOn(timeline, objectId, 'opacity')) return null;
            const pair = samplePair(kfs.filter((k) => objectChannelsOf(k).includes('opacity')), frameVal);
            if (!pair?.prev && !pair?.next) return null;
            const a = pair.prev ?? pair.next!;
            const b = pair.next ?? pair.prev!;
            const av = a.opacity ?? 1;
            const bv = b.opacity ?? 1;
            if (a.id === b.id || mode === 'hold' || a.frame === b.frame) return av;
            return av + (bv - av) * ease((frameVal - a.frame) / (b.frame - a.frame), mode);
        })(),
        pose: isObjectChannelOn(timeline, objectId, 'pose') ? pose : undefined,
        poseAdjust: isObjectChannelOn(timeline, objectId, 'pose') ? poseAdjust : undefined,
        bonePoses: isObjectChannelOn(timeline, objectId, 'pose') ? bonePoses : undefined,
        hasPose: isObjectChannelOn(timeline, objectId, 'pose'),
    };
};

export const unionChannels = <T extends string>(a: T[] | undefined, b: T[] | undefined): T[] => (
    [...new Set([...(a ?? []), ...(b ?? [])])]
);

export const snapshotObjectKeyframe = (object: SceneObject, frame: number, channels: ObjectKeyframeChannel[], existing?: ObjectKeyframe): ObjectKeyframe => {
    const scale = 'scale' in object && object.scale ? object.scale : [1, 1, 1] as Vec3;
    const char = object.kind === 'character' ? object as CharacterObject : null;
    return {
        id: existing?.id ?? `ok-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        frame,
        objectId: object.id,
        position: [...object.position] as Vec3,
        rotation: [...object.rotation] as Vec3,
        scale: [...scale] as Vec3,
        opacity: Math.max(0, Math.min(1, object.opacity ?? 1)),
        pose: char?.pose ?? existing?.pose,
        poseAdjust: char?.poseAdjust ? JSON.parse(JSON.stringify(char.poseAdjust)) as CharacterPoseAdjust : existing?.poseAdjust,
        bonePoses: char?.bonePoses ? { ...char.bonePoses } : existing?.bonePoses,
        channels: unionChannels(existing?.channels ?? (existing ? objectChannelsOf(existing) : []), channels),
    };
};

export const snapshotCameraKeyframe = (camera: CameraObject, frame: number, channels: CameraKeyframeChannel[], existing?: CameraKeyframe): CameraKeyframe => ({
    id: existing?.id ?? `kf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    frame,
    cameraId: camera.id,
    position: [...camera.position] as Vec3,
    lookAt: [...camera.lookAt] as Vec3,
    fov: camera.fov,
    channels: unionChannels(existing?.channels ?? (existing ? cameraChannelsOf(existing) : []), channels),
});

export const stripCameraChannel = (timeline: DirectorTimeline, cameraId: string, channel: CameraKeyframeChannel): DirectorTimeline => ({
    ...timeline,
    keyframes: timeline.keyframes
        .map((k) => {
            if (k.cameraId !== cameraId) return k;
            return { ...k, channels: cameraChannelsOf(k).filter((item) => item !== channel) };
        })
        .filter((k) => k.cameraId !== cameraId || cameraChannelsOf(k).length > 0),
});

export const stripObjectChannel = (timeline: DirectorTimeline, objectId: string, channel: ObjectKeyframeChannel): DirectorTimeline => ({
    ...timeline,
    objectKeyframes: (timeline.objectKeyframes ?? [])
        .map((k) => {
            if (k.objectId !== objectId) return k;
            return { ...k, channels: objectChannelsOf(k).filter((item) => item !== channel) };
        })
        .filter((k) => k.objectId !== objectId || objectChannelsOf(k).length > 0),
});


