import type { CanvasNode } from '../../types';
import { createNode } from '../../utils/nodeFactory';
import { DIRECTOR3D_SCENE_SETTING_KEY, type Director3DPersistedState } from '../director3d/director3dPersistence';
import type { CameraObject, PropObject } from '../director3d/types';
import { glbUrl, type ThreedMeta } from './threeDModel';

const makeId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export function resolveThreeDImportUrl(meta?: ThreedMeta | null): string {
    return String(glbUrl(meta) || meta?.source_url || '').trim();
}

export function createDirectorSceneWithImportedModel(params: {
    modelUrl: string;
    name: string;
}): Director3DPersistedState {
    const cameraId = makeId('camera');
    const shotId = makeId('shot');
    const propId = makeId('prop');
    const camera: CameraObject = {
        id: cameraId,
        kind: 'camera',
        name: '机位 1',
        position: [0, 1.8, 4.8],
        rotation: [0, 0, 0],
        color: '#60a5fa',
        labelColor: '#7c83f7',
        lookAt: [0, 1, 0],
        fov: 45,
        screenshots: [],
        lookAtMode: 'coordinate',
        followTargetId: null,
        lookAtTargetId: null,
    };
    const prop: PropObject = {
        id: propId,
        kind: 'prop',
        prop: 'building',
        name: params.name || '导入模型',
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        color: '#d8d4cc',
        modelUrl: params.modelUrl,
    };
    return {
        version: 1,
        settings: {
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
            lockCameraToView: true,
            autoKeyframe: false,
            compositionGuides: 'off',
            showMotionPaths: true,
            showHeightLines: false,
            showCanvasMask: true,
            exportAbstractCharacters: false,
        },
        objects: [camera, prop],
        selectedId: propId,
        viewMode: 'director',
        aspectRatio: 'auto',
        shots: [{ id: shotId, name: camera.name, cameraId, aspectRatio: 'auto' }],
        activeShotId: shotId,
        timeline: { fps: 24, durationSeconds: 15, loop: false, interpolation: 'linear', keyframes: [] },
        tool: 'select',
    };
}

export function requestOpenDirector3D(nodeId: string) {
    window.dispatchEvent(new CustomEvent('qiaodoumayi-open-director-3d', { detail: { nodeId } }));
}

export function upsertDirectorNodeWithImportedModel(params: {
    nodes: CanvasNode[];
    generateId: () => string;
    source?: CanvasNode;
    sourceNodeId?: string;
    meta: ThreedMeta;
    title: string;
}): { node: CanvasNode; created: boolean } {
    const modelUrl = resolveThreeDImportUrl(params.meta);
    if (!modelUrl) throw new Error('没有可导入的 3D 模型');
    const sourceId = params.source?.id || params.sourceNodeId || '';
    const scene = createDirectorSceneWithImportedModel({
        modelUrl,
        name: params.title || params.source?.nodeName || '导入模型',
    });
    const existing = sourceId
        ? params.nodes.find(
              (node) =>
                  node.type === 'director-3d' &&
                  node.settings?.threeDSourceNodeId === sourceId,
          )
        : undefined;
    if (existing) {
        return {
            node: {
                ...existing,
                settings: {
                    ...(existing.settings || {}),
                    threeDSourceNodeId: sourceId,
                    [DIRECTOR3D_SCENE_SETTING_KEY]: scene,
                },
            },
            created: false,
        };
    }
    const node = createNode(
        params.generateId(),
        'director-3d',
        (params.source?.x || 120) + (params.source?.width || 375) + 40,
        params.source?.y || 120,
        params.source?.nodeName ? `${params.source.nodeName} 导演台` : '3D导演台',
        {
            ...(sourceId ? { threeDSourceNodeId: sourceId } : {}),
            [DIRECTOR3D_SCENE_SETTING_KEY]: scene,
        },
        params.nodes,
    );
    return { node, created: true };
}
