import { useCallback, useReducer } from 'react';
import { parseDirector3DPersistedState } from './director3dPersistence';
import { PROP_PRESETS } from './director3dPresets';
import { detachChildrenBeforeDelete, reparentObjects } from './objectHierarchy';
import { getPropModel } from './propCatalog';
import { isObjectMarkedVisible, layerInFrame, layerOutFrame, objectClips } from './sceneVisibility';
import type {
    AspectRatio,
    CameraKeyframe,
    CameraObject,
    CharacterObject,
    DirectorTimeline,
    ObjectKeyframe,
    CrowdObject,
    DirectorSceneDocument,
    DirectorShot,
    DirectorSceneSettings,
    DirectorTool,
    DirectorViewMode,
    GeometryKind,
    GeometryObject,
    LightKind,
    LightObject,
    PropKind,
    PropObject,
    SceneObject,
    Vec3,
} from './types';
import type { Director3DPersistedState } from './director3dPersistence';

interface Snapshot extends DirectorSceneDocument {
    tool: DirectorTool;
}

export interface DirectorState extends Snapshot {
    past: Snapshot[];
    future: Snapshot[];
}

type DirectorAction =
    | { type: 'replace-scene'; scene: Director3DPersistedState }
    | { type: 'select'; id: string | null }
    | { type: 'set-view-mode'; viewMode: DirectorViewMode }
    | { type: 'set-tool'; tool: DirectorTool }
    | { type: 'set-aspect-ratio'; aspectRatio: AspectRatio }
    | { type: 'update-settings'; patch: Partial<DirectorSceneSettings> }
    | { type: 'add-object'; object: SceneObject }
    | { type: 'add-objects'; objects: SceneObject[]; selectedId: string }
    | { type: 'update-object'; id: string; patch: Partial<SceneObject>; transient?: boolean }
    | { type: 'set-object-parent'; id: string; parentId: string | null }
    | { type: 'delete-object'; id: string }
    | { type: 'duplicate-object'; id: string }
    | { type: 'add-screenshot'; cameraId: string; dataUrl: string }
    | { type: 'delete-screenshot'; cameraId: string; screenshotId: string }
    | { type: 'clear-screenshots'; cameraId: string }
    | { type: 'toggle-object-visible'; id: string }
    | { type: 'toggle-object-locked'; id: string }
    | { type: 'replace-objects'; objects: SceneObject[]; selectedId: string | null }
    | { type: 'add-shot'; shot: DirectorShot }
    | { type: 'duplicate-shot'; id: string }
    | { type: 'rename-shot'; id: string; name: string }
    | { type: 'update-shot'; id: string; patch: Partial<DirectorShot> }
    | { type: 'delete-shot'; id: string }
    | { type: 'select-shot'; id: string }
    | { type: 'record-camera-keyframe'; keyframe: CameraKeyframe }
    | { type: 'delete-camera-keyframe'; id: string }
    | { type: 'set-timeline'; patch: Partial<DirectorTimeline> }
    | { type: 'record-object-keyframe'; keyframe: ObjectKeyframe }
    | { type: 'delete-object-keyframe'; id: string }
    | { type: 'move-camera-keyframe'; id: string; frame: number }
    | { type: 'move-object-keyframe'; id: string; frame: number }
    | { type: 'split-object-at'; id: string; frame: number; totalFrames: number }
    | { type: 'set-layer-span'; id: string; inFrame: number; outFrame: number; keyDelta?: number; totalFrames: number; clipId?: string }
    | { type: 'undo' }
    | { type: 'redo' };

const makeId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
const LAYER_LABEL_COLORS = ['#7c83f7', '#ef5350', '#42a5f5', '#ab47bc', '#26a69a', '#ffa726', '#ec407a', '#66bb6a'];
const layerLabelColor = (index: number) => LAYER_LABEL_COLORS[(Math.max(1, index) - 1) % LAYER_LABEL_COLORS.length];

const defaultSettings: DirectorSceneSettings = {
    scale: 1,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    skyColor: '#060608',
    showLabels: true,
    gridSnap: false,
    gaussianGroundSnap: true,
    showGround: true,
    showGrid: true,
    opacity: 0.4,
    groundHeight: 0,
    panoramaRotation: 0,
    panoramaRadius: 60,
    referenceOpacity: 0.5,
    referenceScale: 3,
    referenceRotation: 0,
    referenceInExport: false,
    ambientIntensity: 0.58,
    keyIntensity: 1.4,
    fillIntensity: 0.5,
    keyAzimuth: 39,
    keyElevation: 51,
    exposure: 1,
    ambientColor: '#ffffff',
    keyColor: '#ffffff',
    fillColor: '#a9c2c6',
    footLock: false,
    lockCameraToView: true,
    autoKeyframe: false,
    compositionGuides: 'off',
    showMotionPaths: true,
    showHeightLines: false,
    showCanvasMask: true,
    exportAbstractCharacters: false,
};

const initialCamera: CameraObject = {
    id: makeId('camera'),
    kind: 'camera',
    name: '机位 1',
    position: [0, 1.8, 4.8],
    rotation: [0, 0, 0],
    color: '#60a5fa',
    labelColor: layerLabelColor(1),
    lookAt: [0, 1, 0],
    fov: 45,
    screenshots: [],
    lookAtMode: 'coordinate',
    followTargetId: null,
    lookAtTargetId: null,
};

const toSnapshot = (state: DirectorState): Snapshot => ({
    version: state.version,
    settings: state.settings,
    objects: state.objects,
    selectedId: state.selectedId,
    viewMode: state.viewMode,
    aspectRatio: state.aspectRatio,
    shots: state.shots,
    activeShotId: state.activeShotId,
    timeline: state.timeline,
    jimengDirector: state.jimengDirector,
    tool: state.tool,
});

const fromSnapshot = (snapshot: Snapshot, past: Snapshot[], future: Snapshot[]): DirectorState => ({
    ...snapshot,
    past,
    future,
});

const commit = (state: DirectorState, next: Snapshot): DirectorState => ({
    ...next,
    past: [...state.past, toSnapshot(state)].slice(-80),
    future: [],
});

const removeObjectTree = (objects: SceneObject[], id: string) => {
    const target = objects.find((object) => object.id === id);
    const deleteIds = new Set<string>([id]);
    if (target?.kind === 'crowd') {
        target.childrenIds.forEach((childId) => deleteIds.add(childId));
    }
    return detachChildrenBeforeDelete(objects, deleteIds)
        .filter((object) => !deleteIds.has(object.id))
        .map((object) => {
            if (object.kind !== 'crowd') return object;
            return { ...object, childrenIds: object.childrenIds.filter((childId) => !deleteIds.has(childId)) };
        });
};

export function reducer(state: DirectorState, action: DirectorAction): DirectorState {
    switch (action.type) {
        case 'replace-scene':
            return commit(state, { ...action.scene, tool: action.scene.tool ?? 'select' });
        case 'select':
            return { ...state, selectedId: action.id };
        case 'set-view-mode':
            return { ...state, viewMode: action.viewMode };
        case 'set-tool':
            return { ...state, tool: action.tool };
        case 'set-aspect-ratio':
            return commit(state, {
                ...toSnapshot(state),
                aspectRatio: action.aspectRatio,
                shots: (state.shots ?? []).map((shot) => (shot.id === state.activeShotId ? { ...shot, aspectRatio: action.aspectRatio } : shot)),
            });
        case 'add-shot':
            return commit(state, {
                ...toSnapshot(state),
                shots: [...(state.shots ?? []), action.shot],
                activeShotId: action.shot.id,
            });
        case 'duplicate-shot': {
            const source = (state.shots ?? []).find((shot) => shot.id === action.id);
            if (!source) return state;
            const sourceCamera = state.objects.find((item): item is CameraObject => item.kind === 'camera' && item.id === source.cameraId);
            if (!sourceCamera) return state;
            const copyCamera = structuredClone(sourceCamera) as CameraObject;
            copyCamera.id = makeId('camera');
            copyCamera.name = `机位 ${state.objects.filter((item) => item.kind === 'camera').length + 1}`;
            copyCamera.position = [sourceCamera.position[0] + 0.6, sourceCamera.position[1], sourceCamera.position[2] + 0.6];
            copyCamera.screenshots = [];
            const copyShot: DirectorShot = { id: makeId('shot'), name: copyCamera.name, cameraId: copyCamera.id, aspectRatio: source.aspectRatio, referenceImageUrl: source.referenceImageUrl, referenceOpacity: source.referenceOpacity, referenceScale: source.referenceScale, referenceRotation: source.referenceRotation, referenceInExport: source.referenceInExport };
            return commit(state, {
                ...toSnapshot(state),
                objects: [...state.objects, copyCamera],
                shots: [...(state.shots ?? []), copyShot],
                activeShotId: copyShot.id,
                selectedId: copyCamera.id,
            });
        }
        case 'update-shot': {
            return commit(state, {
                ...toSnapshot(state),
                shots: (state.shots ?? []).map((item) => (item.id === action.id ? { ...item, ...action.patch } : item)),
            });
        }
        case 'rename-shot': {
            const shot = (state.shots ?? []).find((item) => item.id === action.id);
            if (!shot) return state;
            return commit(state, {
                ...toSnapshot(state),
                shots: (state.shots ?? []).map((item) => (item.id === action.id ? { ...item, name: action.name } : item)),
                objects: state.objects.map((object) => (object.id === shot.cameraId ? ({ ...object, name: action.name } as SceneObject) : object)),
            });
        }
        case 'delete-shot': {
            const removed = (state.shots ?? []).find((shot) => shot.id === action.id);
            const shots = (state.shots ?? []).filter((shot) => shot.id !== action.id);
            if (shots.length === 0) return state;
            const activeShotId = state.activeShotId === action.id ? shots[0].id : state.activeShotId;
            const active = shots.find((shot) => shot.id === activeShotId) ?? shots[0];
            const cameraStillUsed = Boolean(removed && shots.some((shot) => shot.cameraId === removed.cameraId));
            const objects = removed && !cameraStillUsed ? removeObjectTree(state.objects, removed.cameraId) : state.objects;
            const targetCamera = objects.find((item) => item.id === active.cameraId);
            return commit(state, {
                ...toSnapshot(state),
                objects,
                shots,
                activeShotId,
                selectedId: targetCamera ? active.cameraId : (state.selectedId && objects.some((item) => item.id === state.selectedId) ? state.selectedId : null),
                aspectRatio: active.aspectRatio,
            });
        }
        case 'select-shot': {
            const shot = (state.shots ?? []).find((item) => item.id === action.id);
            if (!shot) return state;
            const targetCamera = state.objects.find((item) => item.id === shot.cameraId);
            return {
                ...state,
                activeShotId: shot.id,
                selectedId: targetCamera ? shot.cameraId : state.selectedId,
                aspectRatio: shot.aspectRatio,
            };
        }
        case 'update-settings':
            return commit(state, { ...toSnapshot(state), settings: { ...state.settings, ...action.patch } });
        case 'add-object':
            return commit(state, { ...toSnapshot(state), objects: [...state.objects, action.object], selectedId: action.object.id });
        case 'add-objects':
            return commit(state, { ...toSnapshot(state), objects: [...state.objects, ...action.objects], selectedId: action.selectedId });
        case 'update-object': {
            const objects = state.objects.map((object) =>
                object.id === action.id ? ({ ...object, ...action.patch } as SceneObject) : object,
            );
            const renamedCamera = state.objects.some((object) => object.id === action.id && object.kind === 'camera')
                && typeof action.patch.name === 'string';
            const shots = renamedCamera
                ? (state.shots ?? []).map((shot) => (shot.cameraId === action.id ? { ...shot, name: action.patch.name as string } : shot))
                : state.shots;
            const next = { ...toSnapshot(state), objects, shots };
            return action.transient ? { ...state, objects, shots } : commit(state, next);
        }
        case 'set-object-parent': {
            const objects = reparentObjects(state.objects, action.id, action.parentId);
            if (objects === state.objects) return state;
            return commit(state, { ...toSnapshot(state), objects });
        }
        case 'delete-object': {
            const objects = removeObjectTree(state.objects, action.id);
            const synced = syncShotsToCameras(objects, state.shots, state.aspectRatio, state.activeShotId);
            const remainingIds = new Set(objects.map((object) => object.id));
            const timeline = state.timeline ?? createDefaultTimeline();
            return commit(state, {
                ...toSnapshot(state),
                objects,
                shots: synced.shots,
                activeShotId: synced.activeShotId,
                timeline: {
                    ...timeline,
                    characterAnimationClips: (timeline.characterAnimationClips ?? []).filter((clip) => remainingIds.has(clip.objectId)),
                },
                selectedId: state.selectedId === action.id ? null : state.selectedId,
            });
        }
        case 'duplicate-object': {
            const source = state.objects.find((object) => object.id === action.id);
            if (!source) return state;
            const copy = structuredClone(source) as SceneObject;
            copy.id = makeId(source.kind);
            copy.name = `${source.name} 副本`;
            copy.position = [source.position[0] + 0.45, source.position[1], source.position[2] + 0.25];
            if (copy.kind === 'crowd') copy.childrenIds = [];
            if (copy.kind === 'camera') {
                copy.screenshots = [];
                const shot = createShot(copy.id, state.aspectRatio, copy.name);
                return commit(state, {
                    ...toSnapshot(state),
                    objects: [...state.objects, copy],
                    selectedId: copy.id,
                    shots: [...(state.shots ?? []), shot],
                    activeShotId: shot.id,
                });
            }
            return commit(state, { ...toSnapshot(state), objects: [...state.objects, copy], selectedId: copy.id });
        }
        case 'add-screenshot': {
            const objects = state.objects.map((object) => {
                if (object.kind !== 'camera' || object.id !== action.cameraId) return object;
                return {
                    ...object,
                    screenshots: [
                        {
                            id: makeId('shot'),
                            createdAt: Date.now(),
                            dataUrl: action.dataUrl,
                            cameraName: object.name,
                        },
                        ...object.screenshots,
                    ].slice(0, 12),
                };
            });
            return commit(state, { ...toSnapshot(state), objects });
        }
        case 'delete-screenshot': {
            const objects = state.objects.map((object) => {
                if (object.kind !== 'camera' || object.id !== action.cameraId) return object;
                return {
                    ...object,
                    screenshots: object.screenshots.filter((shot) => shot.id !== action.screenshotId),
                };
            });
            return commit(state, { ...toSnapshot(state), objects });
        }
        case 'toggle-object-visible': {
            const target = state.objects.find((object) => object.id === action.id);
            if (!target) return state;
            const nextVisible = !isObjectMarkedVisible(target);
            const affectedIds = new Set<string>([action.id]);
            if (target.kind === 'crowd') {
                target.childrenIds.forEach((childId) => affectedIds.add(childId));
            }
            const objects = state.objects.map((object) =>
                affectedIds.has(object.id) ? ({ ...object, visible: nextVisible } as SceneObject) : object,
            );
            return commit(state, { ...toSnapshot(state), objects });
        }
        case 'clear-screenshots': {
            const objects = state.objects.map((object) => object.kind === 'camera' && object.id === action.cameraId ? { ...object, screenshots: [] } : object);
            return commit(state, { ...toSnapshot(state), objects });
        }
        case 'toggle-object-locked': {
            const objects = state.objects.map((object) =>
                object.id === action.id ? ({ ...object, locked: !object.locked } as SceneObject) : object,
            );
            return commit(state, { ...toSnapshot(state), objects });
        }
        case 'replace-objects': {
            const synced = syncShotsToCameras(action.objects, undefined, state.aspectRatio, null);
            return commit(state, { ...toSnapshot(state), objects: action.objects, selectedId: action.selectedId, shots: synced.shots, activeShotId: synced.activeShotId });
        }
        case 'record-camera-keyframe': {
            const timeline = state.timeline ?? createDefaultTimeline();
            const idx = timeline.keyframes.findIndex((k) => k.frame === action.keyframe.frame && k.cameraId === action.keyframe.cameraId);
            const keyframes = [...timeline.keyframes];
            if (idx >= 0) {
                const prev = keyframes[idx];
                keyframes[idx] = {
                    ...prev,
                    ...action.keyframe,
                    id: prev.id,
                    channels: [...new Set([...(action.keyframe.channels ?? prev.channels ?? ['position', 'lookAt', 'fov'])])],
                };
            } else keyframes.push(action.keyframe);
            keyframes.sort((a, b) => a.frame - b.frame);
            return commit(state, { ...toSnapshot(state), timeline: { ...timeline, keyframes } });
        }
        case 'delete-camera-keyframe':
            return commit(state, { ...toSnapshot(state), timeline: { ...(state.timeline ?? createDefaultTimeline()), keyframes: (state.timeline ?? createDefaultTimeline()).keyframes.filter((k) => k.id !== action.id) } });
        case 'set-timeline':
            return commit(state, { ...toSnapshot(state), timeline: { ...(state.timeline ?? createDefaultTimeline()), ...action.patch } });
        case 'move-camera-keyframe': {
            const timeline = state.timeline ?? createDefaultTimeline();
            const keyframes = timeline.keyframes.map((k) => (k.id === action.id ? { ...k, frame: action.frame } : k)).sort((a, b) => a.frame - b.frame);
            return commit(state, { ...toSnapshot(state), timeline: { ...timeline, keyframes } });
        }
        case 'move-object-keyframe': {
            const timeline = state.timeline ?? createDefaultTimeline();
            const objectKeyframes = (timeline.objectKeyframes ?? []).map((k) => (k.id === action.id ? { ...k, frame: action.frame } : k)).sort((a, b) => a.frame - b.frame);
            return commit(state, { ...toSnapshot(state), timeline: { ...timeline, objectKeyframes } });
        }
        case 'record-object-keyframe': {
            const timeline = state.timeline ?? createDefaultTimeline();
            const list = timeline.objectKeyframes ?? [];
            const idx = list.findIndex((k) => k.frame === action.keyframe.frame && k.objectId === action.keyframe.objectId);
            const nxt = [...list];
            if (idx >= 0) {
                const prev = nxt[idx];
                nxt[idx] = {
                    ...prev,
                    ...action.keyframe,
                    id: prev.id,
                    channels: [...new Set([...(action.keyframe.channels ?? prev.channels ?? ['position', 'rotation', 'scale'])])],
                    bonePoses: action.keyframe.bonePoses ?? prev.bonePoses,
                    pose: action.keyframe.pose ?? prev.pose,
                    poseAdjust: action.keyframe.poseAdjust ?? prev.poseAdjust,
                };
            } else nxt.push(action.keyframe);
            nxt.sort((a, b) => a.frame - b.frame);
            return commit(state, { ...toSnapshot(state), timeline: { ...timeline, objectKeyframes: nxt } });
        }
        case 'delete-object-keyframe':
            return commit(state, { ...toSnapshot(state), timeline: { ...(state.timeline ?? createDefaultTimeline()), objectKeyframes: (state.timeline?.objectKeyframes ?? []).filter((k) => k.id !== action.id) } });
        case 'split-object-at': {
            const source = state.objects.find((object) => object.id === action.id);
            if (!source || source.kind === 'crowd') return state;
            const total = Math.max(1, action.totalFrames);
            const inFrame = layerInFrame(source);
            const outFrame = layerOutFrame(source, total);
            if (action.frame <= inFrame || action.frame >= outFrame) return state;
            const sharedColor = source.labelColor ?? source.color;
            const copy = structuredClone(source) as SceneObject;
            copy.id = makeId(source.kind);
            copy.labelColor = sharedColor;
            copy.inFrame = action.frame;
            copy.outFrame = outFrame;
            copy.clips = undefined;
            if (copy.kind === 'camera') copy.screenshots = [];
            const original = { ...source, inFrame, outFrame: action.frame, clips: undefined, labelColor: sharedColor } as SceneObject;
            const index = state.objects.findIndex((object) => object.id === source.id);
            const objects = [...state.objects.slice(0, index + 1), copy, ...state.objects.slice(index + 1)].map((object) => (
                object.id === original.id ? original : object
            ));
            const timeline = state.timeline ?? createDefaultTimeline();
            const cameraKeys = source.kind === 'camera'
                ? (timeline.keyframes ?? []).filter((kf) => kf.cameraId === source.id).map((kf) => ({
                    ...kf,
                    id: makeId('kf'),
                    cameraId: copy.id,
                }))
                : [];
            const objectKeys = source.kind !== 'camera'
                ? (timeline.objectKeyframes ?? []).filter((kf) => kf.objectId === source.id).map((kf) => ({
                    ...kf,
                    id: makeId('ok'),
                    objectId: copy.id,
                }))
                : [];
            const nextTimeline = {
                ...timeline,
                keyframes: cameraKeys.length ? [...timeline.keyframes, ...cameraKeys].sort((a, b) => a.frame - b.frame) : timeline.keyframes,
                objectKeyframes: objectKeys.length ? [...(timeline.objectKeyframes ?? []), ...objectKeys].sort((a, b) => a.frame - b.frame) : timeline.objectKeyframes,
            };
            if (copy.kind === 'camera') {
                const shot = createShot(copy.id, state.aspectRatio, copy.name);
                return commit(state, {
                    ...toSnapshot(state),
                    objects,
                    selectedId: copy.id,
                    shots: [...(state.shots ?? []), shot],
                    timeline: nextTimeline,
                });
            }
            return commit(state, { ...toSnapshot(state), objects, selectedId: copy.id, timeline: nextTimeline });
        }
        case 'set-layer-span': {
            const source = state.objects.find((object) => object.id === action.id);
            if (!source || source.kind === 'crowd') return state;
            const total = Math.max(1, action.totalFrames);
            const clips = objectClips(source, total);
            const clipId = action.clipId ?? clips[0]?.id;
            const clipIndex = clips.findIndex((clip) => clip.id === clipId);
            if (clipIndex < 0) return state;
            let inFrame = Math.max(0, Math.min(total - 1, Math.round(action.inFrame)));
            let outFrame = Math.max(inFrame + 1, Math.min(total, Math.round(action.outFrame)));
            const prevClip = clips[clipIndex - 1];
            const nextClip = clips[clipIndex + 1];
            if (prevClip) inFrame = Math.max(inFrame, prevClip.outFrame);
            if (nextClip) outFrame = Math.min(outFrame, nextClip.inFrame);
            if (outFrame <= inFrame) return state;
            const nextClips = clips.map((clip, index) => (index === clipIndex ? { ...clip, inFrame, outFrame } : clip));
            const envelopeIn = Math.min(...nextClips.map((clip) => clip.inFrame));
            const envelopeOut = Math.max(...nextClips.map((clip) => clip.outFrame));
            const unchanged = source.clips
                ? source.clips.length === nextClips.length && source.clips.every((clip, index) => clip.inFrame === nextClips[index].inFrame && clip.outFrame === nextClips[index].outFrame && clip.id === nextClips[index].id)
                : source.inFrame === inFrame && source.outFrame === outFrame;
            const delta = nextClips.length > 1 ? 0 : Math.round(action.keyDelta ?? 0);
            if (unchanged && !delta) return state;
            const objects = state.objects.map((object) => (
                object.id === action.id
                    ? ({ ...object, clips: nextClips, inFrame: envelopeIn, outFrame: envelopeOut } as SceneObject)
                    : object
            ));
            const timeline = state.timeline ?? createDefaultTimeline();
            if (!delta) {
                return commit(state, { ...toSnapshot(state), objects, timeline });
            }
            const clampKey = (frame: number) => Math.max(0, Math.min(total - 1, frame + delta));
            const nextTimeline = source.kind === 'camera'
                ? {
                    ...timeline,
                    keyframes: (timeline.keyframes ?? []).map((keyframe) => (
                        keyframe.cameraId === action.id ? { ...keyframe, frame: clampKey(keyframe.frame) } : keyframe
                    )).sort((a, b) => a.frame - b.frame),
                }
                : {
                    ...timeline,
                    objectKeyframes: (timeline.objectKeyframes ?? []).map((keyframe) => (
                        keyframe.objectId === action.id ? { ...keyframe, frame: clampKey(keyframe.frame) } : keyframe
                    )).sort((a, b) => a.frame - b.frame),
                };
            return commit(state, { ...toSnapshot(state), objects, timeline: nextTimeline });
        }
        case 'undo': {
            const previous = state.past[state.past.length - 1];
            if (!previous) return state;
            return fromSnapshot(previous, state.past.slice(0, -1), [toSnapshot(state), ...state.future]);
        }
        case 'redo': {
            const next = state.future[0];
            if (!next) return state;
            return fromSnapshot(next, [...state.past, toSnapshot(state)], state.future.slice(1));
        }
        default:
            return state;
    }
}

const DEFAULT_CHARACTER_COLOR = '#f7f7f7';

const nextFreeSlot = (objects: SceneObject[], kind: SceneObject['kind'], spacing = 1.45): Vec3 => {
    const occupied = objects.filter((item) => item.kind === kind).map((item) => item.position);
    for (let i = 0; i < 80; i += 1) {
        const col = i % 8;
        const row = Math.floor(i / 8);
        const pos: Vec3 = [col * spacing, kind === 'geometry' ? 0.5 : kind === 'light' ? 2.4 : 0, row * spacing];
        const hit = occupied.some((p) => Math.hypot(p[0] - pos[0], p[2] - pos[2]) < spacing * 0.55);
        if (!hit) return pos;
    }
    return [occupied.length * spacing, 0, 0];
};

export const createCharacter = (index = 1, patch: Partial<CharacterObject> = {}): CharacterObject => ({
    id: makeId('character'),
    kind: 'character',
    name: index === 1 ? '角色A' : `角色${String.fromCharCode(64 + Math.min(index, 26))}`,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    color: DEFAULT_CHARACTER_COLOR,
    pose: 'stand',
    scale: [1, 1, 1],
    poseAdjust: {
        body: [0, 0, 0],
        torso: [0, 0, 0],
        head: [0, 0, 0],
        leftArm: [0, 0, 0],
        rightArm: [0, 0, 0],
        leftForearm: [0, 0, 0],
        rightForearm: [0, 0, 0],
        leftLeg: [0, 0, 0],
        rightLeg: [0, 0, 0],
        leftShin: [0, 0, 0],
        rightShin: [0, 0, 0],
    },
    ...patch,
});

export const createGeometry = (geometry: GeometryKind, index: number): GeometryObject => ({
    id: makeId(geometry),
    kind: 'geometry',
    geometry,
    name: ({ box: '立方体', sphere: '球体', cylinder: '圆柱体', ring: '环状体', cone: '圆锥', prism: '棱锥', empty: '空对象' } as const)[geometry] + ` ${index}`,
    position: [0, 0.5, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    color: '#94a3b8',
});

export const createProp = (prop: PropKind, index: number, modelId?: string): PropObject => {
    const model = getPropModel(modelId);
    const kind = model?.kind ?? prop;
    const def = PROP_PRESETS.find((item) => item.kind === kind);
    return {
        id: makeId(kind),
        kind: 'prop',
        prop: kind,
        name: `${model?.label ?? def?.label ?? kind} ${index}`,
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        color: '#d8d4cc',
        modelId: model?.id,
    };
};

const createShot = (cameraId: string, aspectRatio: AspectRatio, name: string): DirectorShot => ({
    id: makeId('shot'),
    name,
    cameraId,
    aspectRatio,
});

export const createLight = (light: LightKind, index: number): LightObject => ({
    id: makeId('light'),
    kind: 'light',
    light,
    name: ({ directional: '方向光', point: '点光', spot: '聚光灯' } as const)[light] + ` ${index}`,
    position: light === 'point' ? [0, 2.4, 0] : [3.2, 4.6, 2.4],
    rotation: light === 'directional' || light === 'spot' ? [-45, 35, 0] : [0, 0, 0],
    color: '#fff4d6',
    intensity: light === 'directional' ? 1.2 : 1.4,
    distance: light === 'directional' ? undefined : 14,
    decay: 2,
    angle: light === 'spot' ? 35 : undefined,
    penumbra: light === 'spot' ? 0.25 : undefined,
});

export const createCamera = (index: number): CameraObject => ({
    id: makeId('camera'),
    kind: 'camera',
    name: `机位 ${index}`,
    position: [0, 1.8, 4.8],
    rotation: [0, 0, 0],
    color: '#60a5fa',
    labelColor: layerLabelColor(index),
    lookAt: [0, 1, 0],
    fov: 45,
    screenshots: [],
    lookAtMode: 'coordinate',
    followTargetId: null,
    lookAtTargetId: null,
});

/** 机位列表与场景摄像机一一对应：名称取摄像机，每台机位只保留一条 */
export const syncShotsToCameras = (
    objects: SceneObject[],
    shots: DirectorShot[] | undefined,
    aspectRatio: AspectRatio,
    activeShotId?: string | null,
): { shots: DirectorShot[]; activeShotId: string | null } => {
    const cameras = objects.filter((object): object is CameraObject => object.kind === 'camera');
    const byCamera = new Map<string, DirectorShot>();
    for (const shot of shots ?? []) {
        if (byCamera.has(shot.cameraId)) continue;
        const camera = cameras.find((item) => item.id === shot.cameraId);
        if (!camera) continue;
        byCamera.set(shot.cameraId, { ...shot, name: camera.name });
    }
    const nextShots = cameras.map((camera) => byCamera.get(camera.id) ?? createShot(camera.id, aspectRatio, camera.name));
    const nextActive = (activeShotId && nextShots.some((shot) => shot.id === activeShotId))
        ? activeShotId
        : (nextShots[0]?.id ?? null);
    return { shots: nextShots, activeShotId: nextActive };
};

const createDefaultTimeline = (): DirectorTimeline => ({ fps: 24, durationSeconds: 15, loop: false, interpolation: 'linear', keyframes: [] });

export const createDefaultDirectorState = (): DirectorState => {
    const shots = [createShot(initialCamera.id, 'auto', initialCamera.name)];
    return {
        version: 1,
        settings: defaultSettings,
        objects: [initialCamera, createCharacter(1)],
        selectedId: null,
        viewMode: 'director',
        aspectRatio: 'auto',
        shots,
        activeShotId: shots[0].id,
        timeline: createDefaultTimeline(),
        tool: 'select',
        past: [],
        future: [],
    };
};

const createDirectorStateFromPersisted = (document: Director3DPersistedState): DirectorState => {
    const objects = document.objects;
    const synced = syncShotsToCameras(objects, document.shots, document.aspectRatio, document.activeShotId);
    return {
        version: document.version,
        // 自动 K 只在当前导演台会话中由用户主动开启；每次重新进入均从关闭开始。
        settings: { ...document.settings, autoKeyframe: false },
        objects,
        selectedId: document.selectedId,
        viewMode: document.viewMode,
        aspectRatio: document.aspectRatio,
        shots: synced.shots,
        activeShotId: synced.activeShotId,
        timeline: document.timeline ?? createDefaultTimeline(),
        jimengDirector: document.jimengDirector,
        tool: document.tool ?? 'select',
        past: [],
        future: [],
    };
};

export const useDirector3DStore = (initialDocument?: Director3DPersistedState | null) => {
    const [state, dispatch] = useReducer(
        reducer,
        initialDocument,
        (document) => {
            const parsed = document ? parseDirector3DPersistedState(document) : null;
            return parsed ? createDirectorStateFromPersisted(parsed) : createDefaultDirectorState();
        },
    );

    const countKind = useCallback((kind: SceneObject['kind']) => state.objects.filter((object) => object.kind === kind).length + 1, [state.objects]);

    const addCharacter = useCallback((patch: Partial<CharacterObject> = {}) => {
        const index = countKind('character');
        const position = patch.position ?? nextFreeSlot(state.objects, 'character');
        const color = patch.color ?? DEFAULT_CHARACTER_COLOR;
        dispatch({ type: 'add-object', object: createCharacter(index, { ...patch, position, color }) });
    }, [countKind, state.objects]);

    const addCrowd = useCallback((rows = 3, columns = 3, spacing = 1.2) => {
        const crowdId = makeId('crowd');
        const crowd: CrowdObject = {
            id: crowdId,
            kind: 'crowd',
            name: `群众 ${countKind('crowd')}`,
            position: [0, 0, 0],
            rotation: [0, 0, 0],
            color: '#f97316',
            childrenIds: [],
        };
        const safeRows = Math.max(1, Math.min(10, Math.round(rows)));
        const safeColumns = Math.max(1, Math.min(10, Math.round(columns)));
        const safeSpacing = Math.max(0.4, Math.min(5, spacing));
        const children = Array.from({ length: safeRows * safeColumns }, (_, index) => {
            const x = (index % safeColumns) - (safeColumns - 1) / 2;
            const z = Math.floor(index / safeColumns) - (safeRows - 1) / 2;
            return createCharacter(index + 1, {
                name: `群众角色 ${index + 1}`,
                parentCrowdId: crowdId,
                position: [x * safeSpacing, 0, z * safeSpacing],
                color: DEFAULT_CHARACTER_COLOR,
            });
        });
        crowd.childrenIds = children.map((child) => child.id);
        dispatch({ type: 'add-objects', objects: [crowd, ...children], selectedId: crowd.id });
    }, [countKind]);

    const addGeometry = useCallback((geometry: GeometryKind) => {
        const object = createGeometry(geometry, countKind('geometry'));
        object.position = nextFreeSlot(state.objects, 'geometry');
        dispatch({ type: 'add-object', object });
    }, [countKind, state.objects]);

    const addProp = useCallback((prop: PropKind, modelId?: string, patch?: Partial<PropObject>) => {
        const object = createProp(prop, countKind('prop'), modelId);
        const position = patch?.position ?? nextFreeSlot(state.objects, 'prop');
        dispatch({ type: 'add-object', object: { ...object, ...patch, kind: 'prop', prop: object.prop, id: object.id, position } });
    }, [countKind, state.objects]);

    const addLight = useCallback((light: LightKind) => {
        const object = createLight(light, countKind('light'));
        object.position = nextFreeSlot(state.objects, 'light');
        dispatch({ type: 'add-object', object });
    }, [countKind, state.objects]);

    const addCamera = useCallback((patch: Partial<CameraObject> = {}) => {
        const base: CameraObject = { ...createCamera(countKind('camera')), ...patch };
        // 若新机位与已有机位位置几乎重叠，向右/向前偏移，避免视觉上“只有一个机位”
        const occupied = state.objects.filter((item): item is CameraObject => item.kind === 'camera').map((item) => item.position);
        const pos = base.position;
        const overlaps = occupied.some((p) => Math.abs(p[0] - pos[0]) < 0.01 && Math.abs(p[1] - pos[1]) < 0.01 && Math.abs(p[2] - pos[2]) < 0.01);
        if (overlaps) base.position = [pos[0] + 0.6, pos[1], pos[2] + 0.6];
        dispatch({ type: 'add-object', object: base });
        // 机位列表与场景摄像机一一对应
        dispatch({ type: 'add-shot', shot: createShot(base.id, state.aspectRatio, base.name) });
    }, [countKind, state.objects, state.shots, state.aspectRatio]);

    const updateObject = useCallback((id: string, patch: Partial<SceneObject>, transient = false) => {
        dispatch({ type: 'update-object', id, patch, transient });
    }, []);
    const setObjectParent = useCallback((id: string, parentId: string | null) => {
        dispatch({ type: 'set-object-parent', id, parentId });
    }, []);

    const updateSettings = useCallback((patch: Partial<DirectorSceneSettings>) => dispatch({ type: 'update-settings', patch }), []);
    const selectedObject = state.objects.find((object) => object.id === state.selectedId) ?? null;

    return {
        state,
        selectedObject,
        dispatch,
        actions: {
            replaceScene: (scene: Director3DPersistedState) => dispatch({ type: 'replace-scene', scene }),
            addCharacter,
            addCrowd,
            addGeometry,
            addProp,
            addLight,
            addCamera,
            updateObject,
            setObjectParent,
            updateSettings,
            select: (id: string | null) => dispatch({ type: 'select', id }),
            deleteObject: (id: string) => dispatch({ type: 'delete-object', id }),
            duplicateObject: (id: string) => dispatch({ type: 'duplicate-object', id }),
            setViewMode: (viewMode: DirectorViewMode) => dispatch({ type: 'set-view-mode', viewMode }),
            setTool: (tool: DirectorTool) => dispatch({ type: 'set-tool', tool }),
            setAspectRatio: (aspectRatio: AspectRatio) => dispatch({ type: 'set-aspect-ratio', aspectRatio }),
            addShot: () => {
                // 新建机位 = 场景里加一台摄像机 + 列表里加对应条目
                const newCamera = createCamera(countKind('camera'));
                const occupied = state.objects.filter((item): item is CameraObject => item.kind === 'camera').map((item) => item.position);
                const pos = newCamera.position;
                const overlaps = occupied.some((p) => Math.abs(p[0] - pos[0]) < 0.01 && Math.abs(p[1] - pos[1]) < 0.01 && Math.abs(p[2] - pos[2]) < 0.01);
                if (overlaps) newCamera.position = [pos[0] + 0.6, pos[1], pos[2] + 0.6];
                dispatch({ type: 'add-object', object: newCamera });
                dispatch({ type: 'add-shot', shot: createShot(newCamera.id, state.aspectRatio, newCamera.name) });
            },
            duplicateShot: (id: string) => dispatch({ type: 'duplicate-shot', id }),
            renameShot: (id: string, name: string) => dispatch({ type: 'rename-shot', id, name }),
            deleteShot: (id: string) => dispatch({ type: 'delete-shot', id }),
            selectShot: (id: string) => dispatch({ type: 'select-shot', id }),
            updateShotReference: (id: string, patch: Partial<DirectorShot>) => dispatch({ type: 'update-shot', id, patch }),
            recordCameraKeyframe: (keyframe: CameraKeyframe) => dispatch({ type: 'record-camera-keyframe', keyframe }),
            deleteCameraKeyframe: (id: string) => dispatch({ type: 'delete-camera-keyframe', id }),
            setTimeline: (patch: Partial<DirectorTimeline>) => dispatch({ type: 'set-timeline', patch }),
            recordObjectKeyframe: (keyframe: ObjectKeyframe) => dispatch({ type: 'record-object-keyframe', keyframe }),
            deleteObjectKeyframe: (id: string) => dispatch({ type: 'delete-object-keyframe', id }),
            moveCameraKeyframe: (id: string, frame: number) => dispatch({ type: 'move-camera-keyframe', id, frame }),
            moveObjectKeyframe: (id: string, frame: number) => dispatch({ type: 'move-object-keyframe', id, frame }),
            splitObjectAt: (id: string, frame: number, totalFrames: number) => dispatch({ type: 'split-object-at', id, frame, totalFrames }),
            setLayerSpan: (id: string, inFrame: number, outFrame: number, totalFrames: number, keyDelta = 0, clipId?: string) =>
                dispatch({ type: 'set-layer-span', id, inFrame, outFrame, totalFrames, keyDelta, clipId }),
            addScreenshot: (cameraId: string, dataUrl: string) => dispatch({ type: 'add-screenshot', cameraId, dataUrl }),
            deleteScreenshot: (cameraId: string, screenshotId: string) =>
                dispatch({ type: 'delete-screenshot', cameraId, screenshotId }),
            clearScreenshots: (cameraId: string) => dispatch({ type: 'clear-screenshots', cameraId }),
            toggleObjectVisible: (id: string) => dispatch({ type: 'toggle-object-visible', id }),
            toggleObjectLocked: (id: string) => dispatch({ type: 'toggle-object-locked', id }),
            resetSceneObjects: () => {
                const camera = createCamera(1);
                const character = createCharacter(1);
                dispatch({ type: 'replace-objects', objects: [camera, character], selectedId: null });
            },
            undo: () => dispatch({ type: 'undo' }),
            redo: () => dispatch({ type: 'redo' }),
        },
    };
};

export const vec3 = (value: unknown): Vec3 => Array.isArray(value) && value.length === 3 ? [Number(value[0]) || 0, Number(value[1]) || 0, Number(value[2]) || 0] : [0, 0, 0];
