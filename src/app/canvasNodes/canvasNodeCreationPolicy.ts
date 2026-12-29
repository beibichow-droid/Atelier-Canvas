import type { CanvasNode, Connection, ViewState } from '../../types';
import {
    MINIMAX_H3_RH_CREATE_TYPE,
    MINIMAX_H3_RH_NODE_NAME,
    minimaxH3RhComfySettings,
} from '../../config/minimaxH3RunningHub';
import { getCurrentModelSettings } from '../../utils/modelSettingsManager';
import { resolveCanvasConnectionInputType } from '../canvasConnection/canvasConnectionPolicy';
import { fusionNodeSettings, fusionNodeSize, FUSION_TEXT } from '../../utils/imageFusionBoard';

type ModelSettingsCategory = 'Image' | 'Video';
type ModelSettingsReader = (category: ModelSettingsCategory) => unknown;

const IMAGE_DEFAULT_NODE_TYPES = new Set([
    'gen-image',
    'generate-character-image',
    'generate-scene-image',
]);
const VIDEO_DEFAULT_NODE_TYPES = new Set([
    'gen-video',
    'generate-character-video',
    'generate-scene-video',
]);

export interface CanvasNodeCreationDescriptor {
    createType: string;
    name?: string;
    defaultSettings: Record<string, unknown>;
    /** 覆盖节点类型默认尺寸（如多图融合画板） */
    size?: { width: number; height: number };
}

export interface CanvasViewportSize {
    width: number;
    height: number;
}

interface BuildNodeCreationConnectionsOptions {
    nodeId: string;
    requestedType: string;
    sourceNodeId?: string;
    targetNodeId?: string;
    sourceNodeIds?: string[];
    sourceNodes: readonly Pick<CanvasNode, 'id' | 'type'>[];
    generateId: () => string;
}

export interface NodeCreationConnections {
    incoming: Connection[];
    outgoing: Connection[];
}

/** 多图融合画板是带 imageFusionBoard 的 input-image 节点 */
export const IMAGE_FUSION_CREATE_TYPE = 'image-fusion';

export function resolveCanvasNodeCreateType(requestedType: string): string {
    if (requestedType === 'smart-build') return 'director-3d';
    if (requestedType === IMAGE_FUSION_CREATE_TYPE) return 'input-image';
    return requestedType === MINIMAX_H3_RH_CREATE_TYPE ? 'rh-comfy' : requestedType;
}

export function loadCanvasNodeDefaultSettings(
    type: string,
    readSettings: ModelSettingsReader = getCurrentModelSettings,
): Record<string, unknown> {
    let settings: Record<string, unknown> = {};
    try {
        const category = IMAGE_DEFAULT_NODE_TYPES.has(type)
            ? 'Image'
            : VIDEO_DEFAULT_NODE_TYPES.has(type)
              ? 'Video'
              : null;
        if (category) {
            const saved = readSettings(category);
            if (saved) settings = saved as Record<string, unknown>;
        }
    } catch (error) {
        console.error('Failed to load global defaults:', error);
    }
    return type === 'text-node'
        ? { ...settings, textNodeComposerOpen: false }
        : settings;
}

export function resolveCanvasNodeCreationDescriptor(
    requestedType: string,
    readSettings: ModelSettingsReader = getCurrentModelSettings,
): CanvasNodeCreationDescriptor {
    const isMinimaxH3Preset = requestedType === MINIMAX_H3_RH_CREATE_TYPE;
    const createType = resolveCanvasNodeCreateType(requestedType);
    const defaultSettings = loadCanvasNodeDefaultSettings(createType, readSettings);
    if (requestedType === 'smart-build') {
        return { createType, name: '智能搭建', defaultSettings: { ...defaultSettings, smartBuild: true } };
    }
    if (requestedType === IMAGE_FUSION_CREATE_TYPE) {
        return { createType, name: FUSION_TEXT.title, defaultSettings: fusionNodeSettings(), size: fusionNodeSize() };
    }
    return {
        createType,
        name: isMinimaxH3Preset ? MINIMAX_H3_RH_NODE_NAME : undefined,
        defaultSettings: isMinimaxH3Preset
            ? { ...defaultSettings, ...minimaxH3RhComfySettings() }
            : defaultSettings,
    };
}

export function resolveCanvasCenterNodePosition(
    view: ViewState,
    viewport: CanvasViewportSize,
    size: { w: number; h: number },
): { x: number; y: number } {
    const zoom = view.zoom > 0 ? view.zoom : 1;
    return {
        x: (viewport.width / 2 - view.x) / zoom - size.w / 2,
        y: (viewport.height / 2 - view.y) / zoom - size.h / 2,
    };
}

export function resolveNodeCreationInputType(
    requestedType: string,
    sourceNodeType: string | undefined,
): Connection['inputType'] | undefined {
    return resolveCanvasConnectionInputType(sourceNodeType, requestedType);
}

export function buildNodeCreationConnections({
    nodeId,
    requestedType,
    sourceNodeId,
    targetNodeId,
    sourceNodeIds,
    sourceNodes,
    generateId,
}: BuildNodeCreationConnectionsOptions): NodeCreationConnections {
    const incomingSourceIds = sourceNodeIds && sourceNodeIds.length > 0
        ? sourceNodeIds
        : sourceNodeId
          ? [sourceNodeId]
          : [];
    const sourceTypeById = new Map<string, string>();
    if (incomingSourceIds.length > 0) {
        sourceNodes.forEach((node) => {
            if (!sourceTypeById.has(node.id)) sourceTypeById.set(node.id, node.type);
        });
    }
    const incoming = incomingSourceIds.map((from) => {
        const sourceType = sourceTypeById.get(from);
        const inputType = resolveNodeCreationInputType(requestedType, sourceType);
        return {
            id: generateId(),
            from,
            to: nodeId,
            ...(inputType ? { inputType } : {}),
        };
    });
    const outgoing = targetNodeId
        ? [{ id: generateId(), from: nodeId, to: targetNodeId }]
        : [];
    return { incoming, outgoing };
}
