import type { CanvasNode } from '../../types';
import type { CodexImageBridgeResult } from '../../utils/codexImageBridge';
import {
    resolveCanvasAgentNodePrompt,
    resolveCanvasAgentNodeText,
} from '../../utils/canvasAgentActionEnvelope';
import {
    advanceCanvasAgentGenLayout,
    resolveCanvasAgentAutoPosition,
    resolveCanvasAgentCollisionAwarePosition,
    resolveCanvasAgentCreatedNodeSize,
    resolveCanvasAgentLayoutAnchor,
    type CanvasAgentAutoLayoutState,
} from '../../utils/canvasAgentAutoLayout';
import { ELEMENT_X_GAP } from '../../utils/canvasAgentTaskShape';
import { findReusableInputImageNode } from '../../utils/canvasAgentInputImageReuse';
import {
    calcCompactGenViewportDisplaySize,
    getCompactGenPreferredViewportRatio,
} from '../../components/nodes/genImageVideo/utils/compactPreviewUtils';
import { getNodeDefaultSize } from '../../utils/nodeFactory';
import { INPUT_IMAGE_AUDIO_STRIP_SIZE } from '../../utils/inputImageAudioStrip';
import { isCanvasAgentInputAudioPayload, resolveCanvasAgentInputAudio } from './canvasAgentInputAudio';
import type {
    CanvasAgentMutationRuntime,
    CanvasAgentPayload,
} from './canvasAgentActionRuntime';

export type CanvasAgentCreateAction = 'create_node' | 'create_gen_image';

type CreatePolicyMutations = Pick<
    CanvasAgentMutationRuntime,
    'generateId' | 'getNodes' | 'resolveNode'
>;

export interface CanvasAgentCreateNodePolicyRuntime {
    mutations: CreatePolicyMutations;
    sessionCreatedGeneratedNodeIds: ReadonlySet<string>;
    forceNewGeneratedNode: boolean;
    layoutState: CanvasAgentAutoLayoutState;
    selectedNodeId: string | null;
    getViewportCenter: () => { x: number; y: number };
    buildSettings: (payload: CanvasAgentPayload) => Record<string, unknown>;
    mergeGenerationPreferences: (
        settings: Record<string, unknown>,
    ) => Record<string, unknown>;
    resolveInputImage: (
        payload: CanvasAgentPayload,
    ) => Promise<CodexImageBridgeResult | null>;
    hasInputImageAssets: () => boolean;
    reportInputImageError: (error: unknown) => void;
    resolveInputAudio?: (
        payload: CanvasAgentPayload,
    ) => Promise<CodexImageBridgeResult | null>;
}

export interface CanvasAgentCreateNodePlan {
    action: CanvasAgentCreateAction;
    payload: CanvasAgentPayload;
    payloadForNode: CanvasAgentPayload;
    id: string;
    type: string;
    forceNew: boolean;
    existingNode?: CanvasNode;
    imagePayload: CodexImageBridgeResult | null;
    nodeName?: string;
    position: { x: number; y: number };
    size: { width: number; height: number };
    normalizeMediaNodeSize: boolean;
    settings: Record<string, unknown>;
    resolvedPrompt?: string;
    resolvedText?: string;
}

const GENERATED_NODE_TYPES = new Set(['gen-image', 'gen-video']);
const NORMALIZED_MEDIA_NODE_TYPES = new Set([
    'input-image',
    'preview',
    'gen-image',
    'gen-video',
]);

function resolveInitialNodeId(
    payload: CanvasAgentPayload,
    type: string,
    forceNew: boolean,
    runtime: CanvasAgentCreateNodePolicyRuntime,
): string {
    let id = String(payload.id || payload.nodeId || '').trim();
    if (!id && !forceNew && GENERATED_NODE_TYPES.has(type)) {
        const sessionCreated = runtime.sessionCreatedGeneratedNodeIds;
        const skipReuse =
            runtime.forceNewGeneratedNode ||
            sessionCreated.size > 0 ||
            Boolean(String(payload.nodeName || payload.prompt || '').trim());
        if (!skipReuse) {
            const reusable = runtime.mutations.getNodes().find(
                (node) =>
                    node.type === type &&
                    !node.isGenerating &&
                    !sessionCreated.has(node.id) &&
                    !String(node.prompt || '').trim() &&
                    !String(node.content || '').trim() &&
                    !node.errorMsg,
            );
            if (reusable) id = reusable.id;
        }
    }
    return id || runtime.mutations.generateId();
}

export function requestedChatImageIndex(payload: CanvasAgentPayload): number | null {
    const requested = Number(payload.imageIndex ?? payload.attachmentIndex ?? payload.chatImageIndex);
    return Number.isInteger(requested) && requested >= 1 ? requested : null;
}

async function resolveCreateInputImage(
    type: string,
    payload: CanvasAgentPayload,
    runtime: CanvasAgentCreateNodePolicyRuntime,
): Promise<CodexImageBridgeResult | null> {
    if (type !== 'input-image') return null;
    if (isCanvasAgentInputAudioPayload(type, payload)) {
        const resolveAudio = runtime.resolveInputAudio ?? resolveCanvasAgentInputAudio;
        return resolveAudio(payload).catch((error) => {
            runtime.reportInputImageError(error);
            return null;
        });
    }
    let imagePayload = await runtime.resolveInputImage(payload).catch((error) => {
        runtime.reportInputImageError(error);
        return null;
    });
    if (!imagePayload && runtime.hasInputImageAssets() && !requestedChatImageIndex(payload)) {
        imagePayload = await runtime
            .resolveInputImage({ ...payload, imageIndex: 1 })
            .catch(() => null);
    }
    return imagePayload;
}

function mergeInputImagePayload(
    payload: CanvasAgentPayload,
    imagePayload: CodexImageBridgeResult | null,
): CanvasAgentPayload {
    if (!imagePayload) return payload;
    const isAudio = imagePayload.settings.mediaType === 'audio';
    return {
        ...payload,
        // The raw audio source is not a prompt; keep the file title like a dropped file does.
        ...(isAudio && !String(payload.prompt || '').trim() ? { prompt: imagePayload.nodeName || 'audio' } : {}),
        content: imagePayload.content,
        settings: {
            ...((payload.settings as Record<string, unknown> | undefined) || {}),
            ...imagePayload.settings,
        },
        _contentAssetId: imagePayload._contentAssetId,
    };
}

export async function prepareCanvasAgentCreateNode(
    action: CanvasAgentCreateAction,
    payload: CanvasAgentPayload,
    runtime: CanvasAgentCreateNodePolicyRuntime,
): Promise<CanvasAgentCreateNodePlan> {
    const type = String(
        payload.type || (action === 'create_gen_image' ? 'gen-image' : 'text-node'),
    );
    const forceNew = payload.forceNew === true;
    let id = resolveInitialNodeId(payload, type, forceNew, runtime);
    const isInputAudio = isCanvasAgentInputAudioPayload(type, payload);
    const defaultSize = isInputAudio
        ? { w: INPUT_IMAGE_AUDIO_STRIP_SIZE.width, h: INPUT_IMAGE_AUDIO_STRIP_SIZE.height }
        : getNodeDefaultSize(type);
    const settingsForSize = runtime.mergeGenerationPreferences(runtime.buildSettings(payload));
    let size = resolveCanvasAgentCreatedNodeSize({
        type,
        defaultWidth: defaultSize.w,
        defaultHeight: defaultSize.h,
        requestedWidth: typeof payload.width === 'number' ? payload.width : undefined,
        requestedHeight: typeof payload.height === 'number' ? payload.height : undefined,
    });
    if (
        GENERATED_NODE_TYPES.has(type) &&
        typeof payload.width !== 'number' &&
        typeof payload.height !== 'number'
    ) {
        const preferred = getCompactGenPreferredViewportRatio({
            type: type as CanvasNode['type'],
            settings: settingsForSize,
        });
        if (preferred) {
            size = calcCompactGenViewportDisplaySize(preferred.w, preferred.h);
        }
    }
    if (isInputAudio) {
        size = { width: INPUT_IMAGE_AUDIO_STRIP_SIZE.width, height: INPUT_IMAGE_AUDIO_STRIP_SIZE.height };
    }
    const normalizeMediaNodeSize =
        isInputAudio ||
        NORMALIZED_MEDIA_NODE_TYPES.has(type) &&
        (typeof payload.width === 'number' || typeof payload.height === 'number');
    const nodes = runtime.mutations.getNodes();
    const selectedNode = runtime.selectedNodeId
        ? runtime.mutations.resolveNode(runtime.selectedNodeId) || null
        : null;
    const anchor = resolveCanvasAgentLayoutAnchor({
        viewportCenter: runtime.getViewportCenter(),
        selectedNode,
        nodes,
    });
    let position = resolveCanvasAgentAutoPosition(runtime.layoutState, {
        type,
        nodeWidth: size.width,
        nodeHeight: size.height,
        anchorX: anchor.x,
        anchorY: anchor.y,
        nodes,
        explicitX: typeof payload.x === 'number' ? payload.x : undefined,
        explicitY: typeof payload.y === 'number' ? payload.y : undefined,
    });
    if (typeof payload.x !== 'number' && typeof payload.y !== 'number') {
        position = resolveCanvasAgentCollisionAwarePosition({
            preferred: position,
            nodeWidth: size.width,
            nodeHeight: size.height,
            anchor: selectedNode,
            nodes,
        });
    }
    if (GENERATED_NODE_TYPES.has(type)) {
        if (typeof payload.x === 'number' && typeof payload.y === 'number') {
            advanceCanvasAgentGenLayout(runtime.layoutState, {
                x: position.x,
                y: position.y,
                width: size.width,
            });
        } else {
            runtime.layoutState.nextGenX = position.x + size.width + ELEMENT_X_GAP;
            runtime.layoutState.anchorY = position.y;
        }
    }

    const imagePayload = await resolveCreateInputImage(type, payload, runtime);
    if (
        type === 'input-image' &&
        !forceNew &&
        !String(payload.id || payload.nodeId || '').trim() &&
        imagePayload
    ) {
        const reusableInput = findReusableInputImageNode(
            runtime.mutations.getNodes(),
            imagePayload,
        );
        if (reusableInput) id = reusableInput.id;
    }
    // Resolve after every reuse policy has finalized the id. This prevents a
    // matched input-image from being appended again with a duplicate id.
    const existingNode = runtime.mutations.resolveNode(id);
    const payloadForNode = mergeInputImagePayload(payload, imagePayload);
    const settings = runtime.mergeGenerationPreferences(
        runtime.buildSettings(payloadForNode),
    );
    const resolvedPrompt = resolveCanvasAgentNodePrompt(payloadForNode);
    const resolvedText = resolveCanvasAgentNodeText(payloadForNode, type);
    if (resolvedPrompt && settings.text === resolvedPrompt) delete settings.text;
    if (resolvedText && settings.text === resolvedText && !resolvedPrompt) {
        delete settings.text;
    }

    return {
        action,
        payload,
        payloadForNode,
        id,
        type,
        forceNew,
        existingNode,
        imagePayload,
        nodeName: typeof payload.nodeName === 'string' ? payload.nodeName : undefined,
        position,
        size,
        normalizeMediaNodeSize,
        settings,
        resolvedPrompt,
        resolvedText,
    };
}
