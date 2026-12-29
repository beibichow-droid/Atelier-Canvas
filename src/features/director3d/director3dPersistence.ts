import type { AspectRatio, CameraKeyframe, CharacterAnimationClip, DirectorSceneDocument, DirectorShot, DirectorTimeline, DirectorTool, ObjectKeyframe, PosePreset, SceneObject } from './types';
import { normalizeObjectHierarchy } from './objectHierarchyPure';

export const DIRECTOR3D_SCENE_SETTING_KEY = '_director3dScene';

export interface Director3DPersistedState extends DirectorSceneDocument {
    tool?: DirectorTool;
}

const isVec3 = (value: unknown): value is [number, number, number] =>
    Array.isArray(value) &&
    value.length === 3 &&
    value.every((item) => typeof item === 'number' && Number.isFinite(item));

const supportedPoses = new Set<PosePreset>([
    'stand', 't', 'walk', 'run', 'sit', 'squat', 'single-knee', 'double-knee', 'akimbo', 'think', 'wave', 'reach',
]);

const normalizeSceneObject = (object: SceneObject): SceneObject => {
    if (object.kind !== 'character') return object;
    return supportedPoses.has(object.pose as PosePreset) ? object : { ...object, pose: 'stand' };
};

const validAspectRatios = new Set<AspectRatio>(['auto', '16:9', '9:16', '1:1', '4:3', '3:4', '2.39:1']);

const normalizeShots = (shots: unknown): DirectorShot[] => {
    if (!Array.isArray(shots)) return [];
    return shots
        .filter((shot): shot is DirectorShot => {
            if (!shot || typeof shot !== 'object') return false;
            const s = shot as Partial<DirectorShot>;
            return typeof s.id === 'string' && typeof s.name === 'string' && typeof s.cameraId === 'string' && validAspectRatios.has(s.aspectRatio as AspectRatio);
        })
        .map((shot) => ({
            id: shot.id,
            name: shot.name,
            cameraId: shot.cameraId,
            aspectRatio: shot.aspectRatio,
            referenceImageUrl: typeof shot.referenceImageUrl === 'string' ? shot.referenceImageUrl : undefined,
            referenceOpacity: typeof shot.referenceOpacity === 'number' ? shot.referenceOpacity : undefined,
            referenceScale: typeof shot.referenceScale === 'number' ? shot.referenceScale : undefined,
            referenceRotation: typeof shot.referenceRotation === 'number' ? shot.referenceRotation : undefined,
            referenceInExport: typeof shot.referenceInExport === 'boolean' ? shot.referenceInExport : undefined,
        }));
};

const normalizeTimeline = (timeline: unknown): DirectorTimeline => {
    const tl = (timeline ?? {}) as Partial<DirectorTimeline>;
    const fps = typeof tl.fps === 'number' && tl.fps > 0 ? Math.round(tl.fps) : 24;
    const durationSeconds = typeof tl.durationSeconds === 'number' && tl.durationSeconds > 0 ? tl.durationSeconds : 15;
    const keyframes = Array.isArray(tl.keyframes) ? tl.keyframes.filter((k): k is CameraKeyframe => {
        if (!k || typeof k !== 'object') return false;
        const kf = k as Partial<CameraKeyframe>;
        return typeof kf.id === 'string' && typeof kf.frame === 'number' && typeof kf.cameraId === 'string' && isVec3(kf.position) && isVec3(kf.lookAt) && typeof kf.fov === 'number';
    }).map((kf) => ({
        ...kf,
        channels: Array.isArray(kf.channels) ? kf.channels.filter((c): c is NonNullable<CameraKeyframe['channels']>[number] => c === 'position' || c === 'lookAt' || c === 'fov') : kf.channels,
    })) : [];
    const objectKeyframes = Array.isArray(tl.objectKeyframes) ? tl.objectKeyframes.filter((k): k is ObjectKeyframe => {
        if (!k || typeof k !== 'object') return false;
        const kf = k as Partial<ObjectKeyframe>;
        return typeof kf.id === 'string' && typeof kf.frame === 'number' && typeof kf.objectId === 'string' && isVec3(kf.position) && isVec3(kf.rotation) && isVec3(kf.scale);
    }).map((kf) => ({
        ...kf,
        bonePoses: kf.bonePoses && typeof kf.bonePoses === 'object' ? kf.bonePoses : undefined,
        opacity: typeof kf.opacity === 'number' ? Math.max(0, Math.min(1, kf.opacity)) : 1,
        channels: Array.isArray(kf.channels) ? kf.channels.filter((c): c is NonNullable<ObjectKeyframe['channels']>[number] => c === 'position' || c === 'rotation' || c === 'scale' || c === 'opacity' || c === 'pose') : kf.channels,
    })) : [];
    const characterAnimationClips = Array.isArray(tl.characterAnimationClips)
        ? tl.characterAnimationClips.filter((item): item is CharacterAnimationClip => {
            if (!item || typeof item !== 'object') return false;
            const clip = item as Partial<CharacterAnimationClip>;
            return typeof clip.id === 'string'
                && typeof clip.objectId === 'string'
                && typeof clip.animationId === 'string'
                && typeof clip.name === 'string'
                && typeof clip.startFrame === 'number'
                && typeof clip.durationFrames === 'number'
                && typeof clip.sourceDurationSeconds === 'number';
        }).map((clip) => ({
            ...clip,
            startFrame: Math.max(0, Math.round(clip.startFrame)),
            durationFrames: Math.max(1, Math.round(clip.durationFrames)),
            sourceDurationSeconds: Math.max(1 / fps, clip.sourceDurationSeconds),
            sourceStartSeconds: typeof clip.sourceStartSeconds === 'number' ? Math.max(0, clip.sourceStartSeconds) : undefined,
            mode: clip.mode === 'once' ? 'once' as const : 'loop' as const,
        }))
        : [];
    return {
        fps,
        durationSeconds,
        loop: Boolean(tl.loop),
        interpolation: tl.interpolation === 'smooth' || tl.interpolation === 'hold' ? tl.interpolation : 'linear',
        keyframes,
        objectKeyframes,
        characterAnimationClips,
        workAreaStart: typeof tl.workAreaStart === 'number' ? Math.max(0, Math.round(tl.workAreaStart)) : undefined,
        workAreaEnd: typeof tl.workAreaEnd === 'number' ? Math.max(0, Math.round(tl.workAreaEnd)) : undefined,
    };
};

/** 参考图叠层默认值（兼容旧工程） */
const referenceDefaults = {
    referenceOpacity: 0.5,
    referenceScale: 3,
    referenceRotation: 0,
    referenceInExport: false,
};

/** 灯光/曝光默认值（与 Viewport3D 现有灯光一致） */
const lightingDefaults = {
    ambientIntensity: 0.58,
    keyIntensity: 1.4,
    fillIntensity: 0.5,
    keyAzimuth: 39,
    keyElevation: 51,
    exposure: 1,
    ambientColor: '#ffffff',
    keyColor: '#ffffff',
    fillColor: '#a9c2c6',
};

export function parseDirector3DPersistedState(raw: unknown): Director3DPersistedState | null {
    if (!raw || typeof raw !== 'object') return null;
    const doc = raw as Partial<Director3DPersistedState>;
    if (doc.version !== 1) return null;
    if (!doc.settings || typeof doc.settings !== 'object') return null;
    if (!Array.isArray(doc.objects)) return null;

    const settings = doc.settings;
    if (
        typeof settings.scale !== 'number' ||
        !isVec3(settings.position) ||
        !isVec3(settings.rotation) ||
        typeof settings.skyColor !== 'string' ||
        typeof settings.showLabels !== 'boolean' ||
        typeof settings.gridSnap !== 'boolean' ||
        typeof settings.showGround !== 'boolean' ||
        typeof settings.opacity !== 'number' ||
        typeof settings.groundHeight !== 'number'
    ) {
        return null;
    }

    return {
        version: 1,
        settings: {
            ...settings,
            skyColor: settings.skyColor === '#d1d5db' ? '#060608' : settings.skyColor,
            opacity: settings.opacity === 1 ? 0.4 : settings.opacity,
            gaussianGroundSnap: typeof settings.gaussianGroundSnap === 'boolean' ? settings.gaussianGroundSnap : true,
            showGrid: typeof settings.showGrid === 'boolean' ? settings.showGrid : true,
            panoramaRotation: typeof settings.panoramaRotation === 'number' ? settings.panoramaRotation : 0,
            panoramaRadius: typeof settings.panoramaRadius === 'number' ? settings.panoramaRadius : 60,
            panoramaImageUrl: typeof settings.panoramaImageUrl === 'string' ? settings.panoramaImageUrl : undefined,
            // 参考图叠层
            referenceImageUrl: typeof settings.referenceImageUrl === 'string' ? settings.referenceImageUrl : undefined,
            referenceOpacity: typeof settings.referenceOpacity === 'number' ? settings.referenceOpacity : referenceDefaults.referenceOpacity,
            referenceScale: typeof settings.referenceScale === 'number' ? settings.referenceScale : referenceDefaults.referenceScale,
            referenceRotation: typeof settings.referenceRotation === 'number' ? settings.referenceRotation : referenceDefaults.referenceRotation,
            referenceInExport: typeof settings.referenceInExport === 'boolean' ? settings.referenceInExport : referenceDefaults.referenceInExport,
            // 灯光/曝光
            ambientIntensity: typeof settings.ambientIntensity === 'number' ? settings.ambientIntensity : lightingDefaults.ambientIntensity,
            keyIntensity: typeof settings.keyIntensity === 'number' ? settings.keyIntensity : lightingDefaults.keyIntensity,
            fillIntensity: typeof settings.fillIntensity === 'number' ? settings.fillIntensity : lightingDefaults.fillIntensity,
            keyAzimuth: typeof settings.keyAzimuth === 'number' ? settings.keyAzimuth : lightingDefaults.keyAzimuth,
            keyElevation: typeof settings.keyElevation === 'number' ? settings.keyElevation : lightingDefaults.keyElevation,
            exposure: typeof settings.exposure === 'number' ? settings.exposure : lightingDefaults.exposure,
            ambientColor: typeof settings.ambientColor === 'string' ? settings.ambientColor : lightingDefaults.ambientColor,
            keyColor: typeof settings.keyColor === 'string' ? settings.keyColor : lightingDefaults.keyColor,
            fillColor: typeof settings.fillColor === 'string' ? settings.fillColor : lightingDefaults.fillColor,
            lockCameraToView: settings.lockCameraToView === true,
            // 旧项目缺少此字段时默认关闭；只有明确保存为 true 才开启。
            autoKeyframe: settings.autoKeyframe === true,
            compositionGuides: settings.compositionGuides === 'thirds' || settings.compositionGuides === 'center'
                ? settings.compositionGuides
                : 'off',
            showMotionPaths: settings.showMotionPaths !== false,
            showHeightLines: settings.showHeightLines === true,
            showCanvasMask: settings.showCanvasMask !== false,
            exportAbstractCharacters: settings.exportAbstractCharacters === true,
        },
        objects: normalizeObjectHierarchy((doc.objects as SceneObject[]).map(normalizeSceneObject)),
        selectedId: typeof doc.selectedId === 'string' || doc.selectedId === null ? doc.selectedId : null,
        viewMode: doc.viewMode === 'camera' || doc.viewMode === 'top' ? doc.viewMode : 'director',
        aspectRatio: doc.aspectRatio ?? 'auto',
        shots: normalizeShots(doc.shots),
        activeShotId: typeof doc.activeShotId === 'string' ? doc.activeShotId : null,
        timeline: normalizeTimeline(doc.timeline),
        jimengDirector: doc.jimengDirector && typeof doc.jimengDirector.projectId === 'string' && typeof doc.jimengDirector.nodeId === 'string'
            && typeof doc.jimengDirector.versionId === 'string' && doc.jimengDirector.savedDraftVersion > 0
            && (doc.jimengDirector.workspace === 'staging' || doc.jimengDirector.workspace === 'performance') ? doc.jimengDirector : undefined,
        tool:
            doc.tool === 'move' ||
            doc.tool === 'rotate' ||
            doc.tool === 'scale' ||
            doc.tool === 'select' ||
            doc.tool === 'pose'
                ? doc.tool
                : 'select',
    };
}

export function exportDirector3DPersistedState(state: {
    version: 1;
    settings: DirectorSceneDocument['settings'];
    objects: DirectorSceneDocument['objects'];
    selectedId: string | null;
    viewMode: DirectorSceneDocument['viewMode'];
    aspectRatio: DirectorSceneDocument['aspectRatio'];
    shots?: DirectorShot[];
    activeShotId?: string | null;
    timeline?: DirectorTimeline;
    jimengDirector?: DirectorSceneDocument['jimengDirector'];
    tool: DirectorTool;
}): Director3DPersistedState {
    return {
        version: 1,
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
    };
}
