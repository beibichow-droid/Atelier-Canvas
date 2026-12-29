import { Euler, Quaternion, Vector3 } from 'three';
import type { Director3DPersistedState } from './director3dPersistence';
import type { AspectRatio, CameraObject, GeometryObject, JimengDirectorSource, SceneObject, Vec3 } from './types';
import { parseJimengPrimitive, primitiveHalfHeight, type JimengPrimitive } from './jimengPrimitive';
import { sampleCameraChannel, sampleObjectChannel } from './timelineChannels';
import { cameraAtFrame } from './sceneVisibility';

type Json = Record<string, any>;
export type DirectorCommand = Record<string, unknown>;
const xyz = (v: Vec3) => ({ x: v[0], y: v[1], z: v[2] });
const vector = (v: Json): Vec3 => {
    if (!v || ![v.x, v.y, v.z].every(n => typeof n === 'number' && Number.isFinite(n))) throw new Error('即梦场景坐标无效');
    return [v.x, v.y, v.z];
};
const offset = (rotation: Vec3, scale: Vec3, halfHeight: number) => new Vector3(0, halfHeight * scale[1], 0)
    .applyEuler(new Euler(...rotation.map(n => n * Math.PI / 180) as Vec3));
const anchored = (position: Vec3, rotation: Vec3, scale: Vec3, p: JimengPrimitive, sign: number): Vec3 =>
    new Vector3(...position).addScaledVector(offset(rotation, scale, primitiveHalfHeight(p)), sign).toArray() as Vec3;
const nativePrimitives: Record<string, JimengPrimitive> = {
    box: { kind: 'cube', sideLength: 1 }, sphere: { kind: 'sphere', radius: 0.55 },
    cylinder: { kind: 'cylinder', radius: 0.5, height: 1 }, cone: { kind: 'cone', radius: 0.55, height: 1.15 },
    ring: { kind: 'torus', majorRadius: 0.5, tubeRadius: 0.16 },
};
const geometryNames = { cube: 'box', cuboid: 'box', sphere: 'sphere', cylinder: 'cylinder', cone: 'cone', pyramid: 'prism', torus: 'ring' } as const;
function remoteTransform(o: GeometryObject, p: JimengPrimitive, position: Vec3, rotation: Vec3, scale: Vec3) {
    // Native rings lie in XY; the official CLI torus lies in XZ.
    if (o.geometry === 'ring' && !o.jimengPrimitive) {
        const q = new Quaternion().setFromEuler(new Euler(...rotation.map(n => n * Math.PI / 180) as Vec3));
        q.multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2));
        const e = new Euler().setFromQuaternion(q);
        rotation = [e.x, e.y, e.z].map(n => n * 180 / Math.PI) as Vec3;
        scale = [scale[0], scale[2], scale[1]];
    }
    return { position: anchored(position, rotation, scale, p, -1), rotation, scale };
}

/** Compile validated LLM scene data into official CLI commands, never shell text. */
export function compileJimengDirector(scene: Director3DPersistedState): DirectorCommand[][] {
    if (scene.objects.length > 120) throw new Error('即梦互通暂支持最多 120 个物体和机位');
    if (scene.settings.scale !== 1 || scene.settings.position.some(n => n !== 0) || scene.settings.rotation.some(n => n !== 0)) throw new Error('请先将场景整体缩放设为 1、平移和旋转归零，再使用即梦互通');
    const commands: DirectorCommand[] = [{ type: 'workspace.select', workspace: 'staging' }];
    const duration = Math.round((scene.timeline?.fps ?? 24) * (scene.timeline?.durationSeconds ?? 15));
    const fps = scene.timeline?.fps ?? 24;
    if (fps < 1 || fps > 60 || duration < 1 || duration > fps * 180) throw new Error('即梦互通暂支持 1–60 FPS、最长 180 秒');
    const geometries = scene.objects.filter((o): o is GeometryObject => o.kind === 'geometry');
    if (scene.objects.some(o => o.kind !== 'geometry' && o.kind !== 'camera' || o.parentId)) throw new Error('即梦互通目前支持无父级的基础白模和相机；请使用几何雏形，角色、道具和独立灯光暂不能同步');
    for (const o of geometries) {
        const p = parseJimengPrimitive(o.jimengPrimitive ?? nativePrimitives[o.geometry]);
        const transform = remoteTransform(o, p, o.position, o.rotation, o.scale);
        commands.push({ type: 'object.add', object: {
            id: o.id, name: o.name, semanticKind: 'prop', kind: 'model', source: 'primitive', rigged: false,
            primitive: p.kind, intrinsicGeometry: p, placementAnchor: 'bottom-center-v1', visible: o.visible !== false,
            color: o.color, opacity: o.opacity ?? 1,
            transform: { position: xyz(transform.position), rotation: xyz(transform.rotation), scale: xyz(transform.scale) },
        } });
    }
    const cameras = scene.objects.filter((o): o is CameraObject => o.kind === 'camera');
    if (!cameras.length) throw new Error('请先添加机位');
    if (cameras.some(c => c.followTargetId || c.lookAtTargetId)) throw new Error('即梦互通暂不支持目标绑定相机，请先改为坐标注视模式');
    for (const c of cameras) {
        const view = { position: xyz(c.position), target: xyz(c.lookAt), fov: c.fov, roll: c.rotation[2], aspectRatio: scene.aspectRatio === 'auto' ? '16:9' : scene.aspectRatio };
        commands.push(c.id === 'scene-camera' ? { type: 'camera.set', id: c.id, name: c.name, patch: view }
            : { type: 'camera.add', camera: { id: c.id, name: c.name, outputPolicy: 'preserve', presetId: 'current-view', currentView: view } });
    }
    const output = scene.shots?.find(s => s.id === scene.activeShotId)?.cameraId ?? cameras[0].id;
    commands.push({ type: 'camera.output', id: output });
    commands.push({ type: 'environment.set', environment: {
        preset: 'studio', backgroundColor: scene.settings.skyColor, groundColor: '#242424', groundVisible: scene.settings.showGround,
        groundOpacity: scene.settings.opacity, exposure: scene.settings.exposure ?? 1,
        keyLight: { color: scene.settings.keyColor ?? '#ffffff', intensity: scene.settings.keyIntensity ?? 1.4, azimuth: scene.settings.keyAzimuth ?? 39, elevation: scene.settings.keyElevation ?? 51, shadows: true },
        fillLight: { color: scene.settings.fillColor ?? '#ffffff', intensity: scene.settings.fillIntensity ?? 0.5 }, rimLight: { color: '#ffffff', intensity: 1.1 },
    } });
    // Create performance only after staging is complete, so both workspaces remain editable.
    commands.push({ type: 'workspace.performance', copyStaging: true }, { type: 'timeline.set', fps, durationFrames: duration, loop: scene.timeline?.loop ?? false });
    const tl = scene.timeline;
    let keyCount = 0;
    const reserveKeys = (count: number) => { keyCount += count; if (keyCount > 60000) throw new Error('镜头关键帧过多，请缩短时长或减少机位'); };
    const sampleFrames = (keys: { frame: number }[]) => {
        const frames = new Set([0, duration, ...keys.map(k => k.frame).filter(f => f >= 0 && f <= duration)]);
        // Keep authored keys and sample between them at 6 Hz; a full-frame CLI save is prohibitively slow.
        for (let frame = 0; frame <= duration; frame += Math.max(1, Math.floor(fps / 6))) frames.add(frame);
        return [...frames].sort((a, b) => a - b);
    };
    if (tl) {
        for (const c of cameras) {
            const keys = tl.keyframes.filter(k => k.cameraId === c.id);
            if (!keys.length) continue;
            const samples: DirectorCommand[] = [];
            for (const frame of sampleFrames(keys)) {
                const sample = sampleCameraChannel(tl, c.id, frame);
                const values: Record<string, number> = { ...Object.fromEntries((sample?.position ?? c.position).map((v, i) => [`position.${'xyz'[i]}`, v])),
                    ...Object.fromEntries((sample?.lookAt ?? c.lookAt).map((v, i) => [`target.${'xyz'[i]}`, v])), 'lens.fov': sample?.fov ?? c.fov };
                for (const [channel, value] of Object.entries(values)) samples.push({ type: 'camera.keyframe', id: c.id, channel, frame, value, interpolation: 'linear' });
            }
            const initial = samples.filter(k => k.frame === 0);
            const changing = new Set(initial.filter(k => samples.some(s => s.channel === k.channel && Math.abs(Number(s.value) - Number(k.value)) > 1e-8)).map(k => k.channel));
            const filtered = samples.filter(k => changing.has(k.channel) || k.frame === 0);
            reserveKeys(filtered.length); commands.push(...filtered);
        }
        for (const o of geometries) {
            if (!tl.objectKeyframes?.some(k => k.objectId === o.id)) continue;
            const frames = sampleFrames(tl.objectKeyframes.filter(k => k.objectId === o.id));
            reserveKeys(frames.length * 9);
            if (tl.objectKeyframes.some(k => k.objectId === o.id && k.channels?.includes('opacity'))) throw new Error('即梦互通暂不支持物体透明度动画');
            const p = parseJimengPrimitive(o.jimengPrimitive ?? nativePrimitives[o.geometry]);
            for (const frame of frames) {
                const sample = sampleObjectChannel(tl, o.id, frame);
                const position = sample?.position ?? o.position, rotation = sample?.rotation ?? o.rotation, scale = sample?.scale ?? o.scale;
                for (const [property, values] of Object.entries(remoteTransform(o, p, position, rotation, scale))) {
                    values.forEach((value, i) => commands.push({ type: 'keyframe.set', id: o.id, channel: `${property}.${'xyz'[i]}`, frame, value, interpolation: 'linear' }));
                }
            }
        }
    }
    let cutCamera = '', cutStart = 0;
    for (let frame = 0; frame <= duration; frame++) {
        const id = frame === duration ? '' : cameraAtFrame(scene.objects, frame, duration)?.id;
        if (id === undefined) throw new Error('时间线存在没有可用机位的帧，请调整机位图层');
        if (id === cutCamera) continue;
        if (cutCamera) commands.push({ type: 'storyboard.add', id: `cut-${cutStart}`, cameraId: cutCamera, durationFrames: frame - cutStart });
        cutCamera = id; cutStart = frame;
    }
    const final = commands;
    if (final.length > 60000) throw new Error('镜头关键帧过多，请缩短时长或减少机位');
    const batches: DirectorCommand[][] = [];
    let workspace = 'staging';
    // The CLI also times out on large valid batches; small checkpoints bound each save.
    for (let i = 0; i < final.length; i += 47) {
        const batch = final.slice(i, i + 47);
        batches.push([{ type: 'workspace.select', workspace }, ...batch]);
        for (const command of batch) {
            if (command.type === 'workspace.select') workspace = String(command.workspace);
            if (command.type === 'workspace.performance') workspace = 'performance';
        }
    }
    return batches;
}

function sampleTrack(keys: Json[], frame: number, fallback: number): number {
    if (!keys.length) return fallback;
    let low = 0, high = keys.length - 1;
    while (low <= high) { const mid = (low + high) >>> 1; if (keys[mid].frame <= frame) low = mid + 1; else high = mid - 1; }
    const a = keys[Math.max(0, high)], b = keys[high + 1];
    if (!b || frame <= a.frame || a.interpolation === 'hold') return a.value;
    const t = (frame - a.frame) / (b.frame - a.frame);
    return a.value + (b.value - a.value) * (a.interpolation === 'smooth' ? t * t * (3 - 2 * t) : t);
}

export function importJimengDirector(document: Json, base: Director3DPersistedState, source: JimengDirectorSource) {
    if (document?.schema !== 'director-stage-document' || document.space?.upAxis !== '+Y' || document.space?.linearUnit !== 'meter' || document.space?.rotation !== 'degrees-xyz') throw new Error('不支持此即梦场景格式或坐标系');
    const remote = document[source.workspace];
    if (!remote || !Array.isArray(remote.objects) || !Array.isArray(remote.cameras?.cameras)) throw new Error('即梦场景缺少工作区或相机');
    const fps = remote.timeline?.fps ?? 24, duration = remote.timeline?.durationFrames ?? 360;
    if (!Number.isInteger(fps) || fps < 1 || fps > 60 || !Number.isInteger(duration) || duration < 1 || duration > fps * 180 || remote.objects.length > 300 || remote.cameras.cameras.length > 32) throw new Error('即梦场景超出互通范围（60 FPS、180 秒、300 个物体、32 个机位）');
    const warnings: string[] = [];
    const objects: SceneObject[] = [];
    const objectKeyframes: NonNullable<Director3DPersistedState['timeline']>['objectKeyframes'] = [];
    const keyframes: NonNullable<Director3DPersistedState['timeline']>['keyframes'] = [];
    let sampleCount = 0;
    const reserveSamples = () => { sampleCount += duration + 1; if (sampleCount > 60000) throw new Error('即梦场景动画采样过多，请缩短时长或分开导入'); };
    const tracks = (raw: unknown): Record<string, Json[]> => {
        if (!raw || typeof raw !== 'object') return {};
        const result: Record<string, Json[]> = {};
        for (const [channel, keys] of Object.entries(raw)) {
            if (!Array.isArray(keys) || keys.some(k => !Number.isInteger(k.frame) || k.frame < 0 || k.frame > duration || !Number.isFinite(k.value))) throw new Error('即梦关键帧无效');
            if (keys.some(k => k.tangents || k.spatialTangents)) throw new Error('此场景含自定义曲线切线，暂不能无损导入；请改为线性关键帧或导入视频');
            if (keys.some(k => !['linear', 'smooth', 'hold'].includes(k.interpolation ?? 'linear'))) throw new Error('不支持此即梦关键帧插值方式');
            result[channel] = [...keys].sort((a, b) => a.frame - b.frame);
        }
        return result;
    };
    for (const raw of remote.objects) {
        if (raw.kind === 'environment') continue;
        let p: JimengPrimitive;
        try { p = parseJimengPrimitive(raw.intrinsicGeometry); } catch { warnings.push(`未导入物体「${raw.name || raw.id}」：暂不支持的素材或形体`); continue; }
        if (raw.parentId || raw.parentGroupId) { warnings.push(`未导入「${raw.name}」：包含尚未适配的父级变换`); continue; }
        const position = vector(raw.transform?.position), rotation = vector(raw.transform?.rotation), scale = vector(raw.transform?.scale);
        const bottomAnchor = raw.placementAnchor === 'bottom-center-v1';
        const o: GeometryObject = { id: String(raw.id), name: String(raw.name || raw.id), kind: 'geometry', geometry: geometryNames[p.kind], jimengPrimitive: p,
            position: bottomAnchor ? anchored(position, rotation, scale, p, 1) : position, rotation, scale, color: /^#[\da-f]{6}$/i.test(raw.color) ? raw.color : '#b8b4ac', visible: raw.visible !== false, opacity: raw.opacity ?? 1 };
        objects.push(o);
        const ts = tracks(remote.timeline?.objectTracks?.[o.id]);
        const animated = Object.values(ts).some(keys => keys.length);
        if (animated) reserveSamples();
        if (animated) for (let frame = 0; frame <= duration; frame++) {
            const get = (property: string, initial: Vec3) => initial.map((v, i) => sampleTrack(ts[`${property}.${'xyz'[i]}`] ?? [], frame, v)) as Vec3;
            const pos = get('position', position), rot = get('rotation', rotation), scl = get('scale', scale);
            objectKeyframes.push({ id: `${o.id}-frame-${frame}`, objectId: o.id, frame, position: bottomAnchor ? anchored(pos, rot, scl, p, 1) : pos, rotation: rot, scale: scl, channels: ['position', 'rotation', 'scale'] });
        }
    }
    const cuts = remote.timeline?.cameraCutTrack?.clips ?? [];
    const cameras = [...remote.cameras.cameras].sort((a, b) => Number(b.id === remote.cameras.outputCameraId) - Number(a.id === remote.cameras.outputCameraId));
    for (const raw of cameras) {
        const c: CameraObject = { id: String(raw.id), name: String(raw.name || raw.id), kind: 'camera', position: vector(raw.transform?.position), lookAt: vector(raw.target?.position),
            rotation: [0, 0, Number(raw.lens?.roll) || 0], fov: raw.lens?.fov, color: '#60a5fa', screenshots: [], lookAtMode: 'coordinate' };
        if (!Number.isFinite(c.fov) || c.fov <= 0 || c.fov >= 180) throw new Error('即梦机位视角无效');
        const spans = cuts.filter((clip: Json) => clip.cameraId === c.id);
        if (cuts.length) {
            c.visible = spans.length > 0;
            c.clips = spans.map((clip: Json) => ({ id: String(clip.id), inFrame: clip.startFrame, outFrame: clip.endFrame }));
            if (spans.length) { c.inFrame = Math.min(...spans.map((s: Json) => s.startFrame)); c.outFrame = Math.max(...spans.map((s: Json) => s.endFrame)); }
        }
        objects.push(c);
        const ts = tracks(raw.tracks);
        if (ts['lens.roll']?.length) warnings.push(`「${c.name}」的动态横滚尚未导入，保留静态角度`);
        const animated = Object.values(ts).some(keys => keys.length);
        if (animated) reserveSamples();
        if (animated) for (let frame = 0; frame <= duration; frame++) keyframes.push({
            id: `${c.id}-frame-${frame}`, cameraId: c.id, frame,
            position: c.position.map((v, i) => sampleTrack(ts[`position.${'xyz'[i]}`] ?? [], frame, v)) as Vec3,
            lookAt: c.lookAt.map((v, i) => sampleTrack(ts[`target.${'xyz'[i]}`] ?? [], frame, v)) as Vec3,
            fov: sampleTrack(ts['lens.fov'] ?? [], frame, c.fov), channels: ['position', 'lookAt', 'fov'],
        });
    }
    if (remote.timeline?.clips?.length) warnings.push('角色动作片段尚未导入，可保留即梦视频作为参考');
    if (remote.selectionGroups?.length) warnings.push('即梦选择组尚未导入，已保留支持的独立物体');
    if (!objects.some(o => o.kind === 'camera')) throw new Error('即梦场景没有可用机位');
    const ratio = (value: string): AspectRatio => ['16:9', '9:16', '1:1', '4:3', '3:4', '2.39:1'].includes(value) ? value as AspectRatio : '16:9';
    const environment = remote.environment ?? {};
    const shots = cameras.map(c => ({ id: `shot-${c.id}`, cameraId: c.id, name: String(c.name || c.id), aspectRatio: ratio(c.lens?.aspectRatio) }));
    const scene: Director3DPersistedState = {
        version: 1, settings: { ...base.settings, position: [0, 0, 0], rotation: [0, 0, 0], scale: 1, groundHeight: 0,
            panoramaImageUrl: undefined, referenceImageUrl: undefined, skyColor: /^#[\da-f]{6}$/i.test(environment.backgroundColor) ? environment.backgroundColor : '#171717',
            showGround: environment.groundVisible !== false, showGrid: false, opacity: environment.groundOpacity ?? base.settings.opacity, exposure: environment.exposure ?? 1,
            keyColor: environment.keyLight?.color ?? '#ffffff', keyIntensity: environment.keyLight?.intensity ?? 1.4,
            keyAzimuth: environment.keyLight?.azimuth ?? 39, keyElevation: environment.keyLight?.elevation ?? 51,
            fillColor: environment.fillLight?.color ?? '#ffffff', fillIntensity: environment.fillLight?.intensity ?? 0.5 },
        objects, shots, activeShotId: `shot-${remote.cameras.outputCameraId}`, selectedId: remote.cameras.outputCameraId,
        viewMode: 'camera', aspectRatio: shots.find(s => s.cameraId === remote.cameras.outputCameraId)?.aspectRatio ?? '16:9', tool: 'select',
        timeline: { fps, durationSeconds: duration / fps, loop: remote.timeline?.loop ?? false, interpolation: 'linear', keyframes, objectKeyframes, characterAnimationClips: [] },
        jimengDirector: source,
    };
    return { scene, warnings };
}
