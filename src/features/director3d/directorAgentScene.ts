import { CLAY_TONES } from './clayTone';
import { exportDirector3DPersistedState, parseDirector3DPersistedState, type Director3DPersistedState } from './director3dPersistence';
import { createCamera, createCharacter, createDefaultDirectorState, createGeometry, createLight, createProp, syncShotsToCameras } from './useDirector3DStore';
import { getPropModel } from './propCatalog';
import { normalizeObjectHierarchy } from './objectHierarchy';
import type { AspectRatio, CameraObject, DirectorSceneSettings, GeometryKind, LightKind, PosePreset, PropKind, SceneObject, Vec3 } from './types';

/** Scene edits an external agent may request; every field is validated before it touches the document. */
export const DIRECTOR_AGENT_POSES: PosePreset[] = ['stand', 't', 'walk', 'run', 'sit', 'squat', 'single-knee', 'double-knee', 'akimbo', 'think', 'wave', 'reach'];
export const DIRECTOR_AGENT_PROPS: PropKind[] = ['chair', 'table', 'sofa', 'arch', 'stairs', 'door', 'window', 'tree', 'car', 'plant', 'building', 'road'];
export const DIRECTOR_AGENT_GEOMETRY: GeometryKind[] = ['box', 'sphere', 'cylinder', 'ring', 'cone', 'prism', 'empty'];
export const DIRECTOR_AGENT_LIGHTS: LightKind[] = ['directional', 'point', 'spot'];
export const DIRECTOR_AGENT_ASPECTS: AspectRatio[] = ['auto', '16:9', '9:16', '1:1', '4:3', '3:4', '2.39:1'];
const NUMERIC_SETTINGS = ['exposure', 'ambientIntensity', 'keyIntensity', 'fillIntensity', 'keyAzimuth', 'keyElevation', 'groundHeight', 'opacity'] as const;
const COLOR_SETTINGS = ['skyColor', 'ambientColor', 'keyColor', 'fillColor'] as const;
const BOOLEAN_SETTINGS = ['showGround', 'showGrid', 'showLabels'] as const;
const MAX_OPS = 64, MAX_OBJECTS = 200, MAX_COORD = 500;

type Op = Record<string, unknown>;
export type DirectorAgentEditResult = { scene: Director3DPersistedState; createdIds: string[] };

const fail = (index: number, message: string): never => { throw new Error(`director_op_invalid: ops[${index}] ${message}`); };
const isColor = (value: unknown): value is string => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
const text = (value: unknown, max = 40) => typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : undefined;

function vec(op: Op, key: string, index: number, limit = MAX_COORD): Vec3 | undefined {
    const value = op[key];
    if (value === undefined) return undefined;
    if (!Array.isArray(value) || value.length !== 3 || !value.every((n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= limit)) {
        fail(index, `${key} must be [x, y, z] numbers within ±${limit}`);
    }
    return value as Vec3;
}

function oneOf<T extends string>(op: Op, key: string, allowed: readonly T[], index: number, required = false): T | undefined {
    const value = op[key];
    if (value === undefined && !required) return undefined;
    if (typeof value !== 'string' || !allowed.includes(value as T)) fail(index, `${key} must be one of ${allowed.join(', ')}`);
    return value as T;
}

/** Common transform/appearance fields shared by add and update operations. */
function objectPatch(op: Op, index: number, kind: SceneObject['kind']): Partial<SceneObject> & Record<string, unknown> {
    const patch: Record<string, unknown> = {};
    const name = text(op.name); if (name) patch.name = name;
    const position = vec(op, 'position', index); if (position) patch.position = position;
    const rotation = vec(op, 'rotation', index, 360); if (rotation) patch.rotation = rotation;
    if (op.color !== undefined) { if (!isColor(op.color)) fail(index, 'color must be #rrggbb'); patch.color = op.color; }
    if (op.visible !== undefined) { if (typeof op.visible !== 'boolean') fail(index, 'visible must be boolean'); patch.visible = op.visible; }
    if (kind === 'character' || kind === 'geometry' || kind === 'prop') {
        const scale = vec(op, 'scale', index, 50); if (scale) patch.scale = scale;
    }
    if (kind === 'geometry' || kind === 'prop') {
        const clayTone = oneOf(op, 'clayTone', CLAY_TONES, index); if (clayTone) patch.clayTone = clayTone;
    }
    if (kind === 'character') {
        const pose = oneOf(op, 'pose', DIRECTOR_AGENT_POSES, index);
        // A new preset discards IK bone overrides, the same as picking a pose in the panel.
        if (pose) Object.assign(patch, { pose, bonePoses: undefined });
    }
    if (kind === 'camera') {
        const lookAt = vec(op, 'lookAt', index); if (lookAt) Object.assign(patch, { lookAt, lookAtMode: 'coordinate', lookAtTargetId: null });
        if (op.fov !== undefined) {
            if (typeof op.fov !== 'number' || !(op.fov >= 10 && op.fov <= 120)) fail(index, 'fov must be 10-120');
            patch.fov = op.fov;
        }
    }
    if (kind === 'light' && op.intensity !== undefined) {
        if (typeof op.intensity !== 'number' || !(op.intensity >= 0 && op.intensity <= 20)) fail(index, 'intensity must be 0-20');
        patch.intensity = op.intensity;
    }
    return patch as Partial<SceneObject> & Record<string, unknown>;
}

export function defaultDirectorScene(): Director3DPersistedState {
    return exportDirector3DPersistedState(createDefaultDirectorState());
}

export function readDirectorScene(raw: unknown): Director3DPersistedState {
    return parseDirector3DPersistedState(raw) ?? defaultDirectorScene();
}

/** Applies validated agent operations in order; any invalid operation rejects the whole edit. */
export function applyDirectorAgentOps(source: Director3DPersistedState, rawOps: unknown): DirectorAgentEditResult {
    if (!Array.isArray(rawOps) || rawOps.length === 0) throw new Error('director_op_invalid: ops[] is required');
    if (rawOps.length > MAX_OPS) throw new Error(`director_op_invalid: at most ${MAX_OPS} ops per request`);
    let scene: Director3DPersistedState = { ...source, objects: [...source.objects] };
    const createdIds: string[] = [];
    const count = (kind: SceneObject['kind']) => scene.objects.filter((object) => object.kind === kind).length + 1;
    const add = (object: SceneObject, index: number) => {
        if (scene.objects.length >= MAX_OBJECTS) fail(index, `scene is limited to ${MAX_OBJECTS} objects`);
        scene.objects.push(object);
        createdIds.push(object.id);
    };
    rawOps.forEach((raw, index) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail(index, 'must be an object');
        const op = raw as Op;
        switch (op.op) {
            case 'reset':
                scene = defaultDirectorScene();
                scene.objects = [...scene.objects];
                return;
            case 'add_character':
                return add(createCharacter(count('character'), objectPatch(op, index, 'character') as never), index);
            case 'add_camera':
                return add({ ...createCamera(count('camera')), ...objectPatch(op, index, 'camera') } as CameraObject, index);
            case 'add_prop': {
                const prop = oneOf(op, 'prop', DIRECTOR_AGENT_PROPS, index, true)!;
                const modelId = text(op.modelId, 64);
                if (modelId && getPropModel(modelId)?.kind !== prop) fail(index, `modelId ${modelId} is not a ${prop}`);
                return add({ ...createProp(prop, count('prop'), modelId), ...objectPatch(op, index, 'prop') } as SceneObject, index);
            }
            case 'add_geometry': {
                const geometry = oneOf(op, 'geometry', DIRECTOR_AGENT_GEOMETRY, index, true)!;
                return add({ ...createGeometry(geometry, count('geometry')), ...objectPatch(op, index, 'geometry') } as SceneObject, index);
            }
            case 'add_light': {
                const light = oneOf(op, 'light', DIRECTOR_AGENT_LIGHTS, index, true)!;
                return add({ ...createLight(light, count('light')), ...objectPatch(op, index, 'light') } as SceneObject, index);
            }
            case 'update_object': {
                const id = text(op.id, 128);
                const target = scene.objects.find((object) => object.id === id);
                if (!target) fail(index, `object not found: ${String(op.id)}`);
                const patch = objectPatch(op, index, target!.kind);
                scene.objects = scene.objects.map((object) => object.id === id ? { ...object, ...patch } as SceneObject : object);
                return;
            }
            case 'delete_object': {
                const id = text(op.id, 128);
                const target = scene.objects.find((object) => object.id === id);
                if (!target) fail(index, `object not found: ${String(op.id)}`);
                const removed = new Set([id!, ...(target!.kind === 'crowd' ? target!.childrenIds : [])]);
                scene.objects = scene.objects.filter((object) => !removed.has(object.id))
                    .map((object) => object.parentId && removed.has(object.parentId) ? { ...object, parentId: null } : object);
                return;
            }
            case 'set_aspect_ratio':
                scene.aspectRatio = oneOf(op, 'aspectRatio', DIRECTOR_AGENT_ASPECTS, index, true)!;
                return;
            case 'update_settings': {
                const patch: Partial<DirectorSceneSettings> = {};
                for (const key of NUMERIC_SETTINGS) {
                    if (op[key] === undefined) continue;
                    if (typeof op[key] !== 'number' || !Number.isFinite(op[key]) || Math.abs(op[key] as number) > 360) fail(index, `${key} must be a number`);
                    (patch as Record<string, unknown>)[key] = op[key];
                }
                for (const key of COLOR_SETTINGS) {
                    if (op[key] === undefined) continue;
                    if (!isColor(op[key])) fail(index, `${key} must be #rrggbb`);
                    (patch as Record<string, unknown>)[key] = op[key];
                }
                for (const key of BOOLEAN_SETTINGS) {
                    if (op[key] === undefined) continue;
                    if (typeof op[key] !== 'boolean') fail(index, `${key} must be boolean`);
                    (patch as Record<string, unknown>)[key] = op[key];
                }
                scene.settings = { ...scene.settings, ...patch };
                return;
            }
            default:
                fail(index, `unknown op: ${String(op.op)}`);
        }
    });
    const objects = normalizeObjectHierarchy(scene.objects);
    const removedIds = new Set(source.objects.map((object) => object.id).filter((id) => !objects.some((object) => object.id === id)));
    const synced = syncShotsToCameras(objects, scene.shots, scene.aspectRatio, scene.activeShotId);
    const timeline = scene.timeline && removedIds.size ? {
        ...scene.timeline,
        keyframes: (scene.timeline.keyframes ?? []).filter((keyframe) => !removedIds.has(keyframe.cameraId)),
        objectKeyframes: (scene.timeline.objectKeyframes ?? []).filter((keyframe) => !removedIds.has(keyframe.objectId)),
        characterAnimationClips: (scene.timeline.characterAnimationClips ?? []).filter((clip) => !removedIds.has(clip.objectId)),
    } : scene.timeline;
    const selectedId = scene.selectedId && objects.some((object) => object.id === scene.selectedId) ? scene.selectedId : null;
    return { scene: { ...scene, objects, selectedId, timeline, shots: synced.shots, activeShotId: synced.activeShotId }, createdIds };
}

/** Compact, agent-readable scene description (no screenshots, FBX data or bone matrices). */
export function summarizeDirectorScene(scene: Director3DPersistedState) {
    const round = (value: Vec3) => value.map((n) => Math.round(n * 1000) / 1000);
    return {
        aspectRatio: scene.aspectRatio,
        settings: Object.fromEntries([...NUMERIC_SETTINGS, ...COLOR_SETTINGS, ...BOOLEAN_SETTINGS].map((key) => [key, scene.settings[key]])),
        objects: scene.objects.map((object) => ({
            id: object.id, kind: object.kind, name: object.name,
            position: round(object.position), rotation: round(object.rotation),
            ...('scale' in object ? { scale: round(object.scale) } : {}),
            ...(object.kind === 'character' ? { pose: object.pose } : {}),
            ...(object.kind === 'camera' ? { lookAt: round(object.lookAt), fov: object.fov, screenshotCount: object.screenshots.length } : {}),
            ...(object.kind === 'prop' ? { prop: object.prop, modelId: object.modelId } : {}),
            ...(object.kind === 'geometry' ? { geometry: object.geometry } : {}),
            ...(object.kind === 'light' ? { light: object.light, intensity: object.intensity } : {}),
            ...(object.parentId ? { parentId: object.parentId } : {}),
            ...(object.visible === false ? { visible: false } : {}),
        })),
        timeline: scene.timeline ? {
            fps: scene.timeline.fps, durationSeconds: scene.timeline.durationSeconds,
            cameraKeyframes: scene.timeline.keyframes?.length ?? 0, objectKeyframes: scene.timeline.objectKeyframes?.length ?? 0,
        } : undefined,
    };
}
