import type { CanvasNode } from '../../types';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import type { CodexImageBridgeResult } from '../../utils/codexImageBridge';
import {
    resolveCanvasAgentNodePrompt,
    resolveCanvasAgentNodeText,
} from '../../utils/canvasAgentActionEnvelope';
import type {
    CanvasAgentMutationRuntime,
    CanvasAgentPayload,
} from './canvasAgentActionRuntime';
import { applyAgentPromptToGenNodeEditor } from '../../utils/genNodePromptContentEditable';
import { requestedChatImageIndex } from './canvasAgentCreateNodePolicy';

type UpdateMutationRuntime = Pick<
    CanvasAgentMutationRuntime,
    'commitNodes' | 'resolveNode'
>;

export interface CanvasAgentUpdateNodeRuntime {
    mutations: UpdateMutationRuntime;
    buildSettings: (payload: CanvasAgentPayload, current?: Record<string, unknown>) => Record<string, unknown>;
    resolveInputImage: (
        payload: CanvasAgentPayload,
    ) => Promise<CodexImageBridgeResult | null>;
    hasInputImageAssets: () => boolean;
    shouldProtectGeneratedNode: (node: CanvasNode) => boolean;
}

const SETTINGS_PAYLOAD_KEYS = [
    'model',
    'ratio',
    'resolution',
    'gptImage2AspectRatio',
    'gptImage2Resolution',
    'duration',
    'batchCount',
    'batchSize',
    'useOss',
    'ossUploadEnabled',
    'isAsync',
    'seedanceVolcIsUploadAsset',
    'seedanceVolcGenerateAudio',
    'seedanceGenerateAudio',
    'platformGroup',
    'settings',
] as const;

function buildDirectNodeUpdates(payload: CanvasAgentPayload): Partial<CanvasNode> {
    const updates = { ...payload };
    delete updates.nodeId;
    delete updates.id;
    delete updates._recipeExactSettings;
    for (const key of SETTINGS_PAYLOAD_KEYS) delete updates[key];
    return updates as Partial<CanvasNode>;
}

function withResolvedInputImage(
    payload: CanvasAgentPayload,
    image: CodexImageBridgeResult,
): CanvasAgentPayload {
    return {
        ...payload,
        content: image.content,
        settings: {
            ...((payload.settings as Record<string, unknown> | undefined) || {}),
            ...image.settings,
        },
        _contentAssetId: image._contentAssetId,
    };
}

function readAssetMetadata(payload: CanvasAgentPayload): {
    role?: string;
    versionGroup?: string;
    assetNote?: string;
} {
    const settings =
        payload.settings && typeof payload.settings === 'object'
            ? (payload.settings as Record<string, unknown>)
            : {};
    return {
        role:
            typeof payload.projectAssetRole === 'string'
                ? payload.projectAssetRole
                : typeof settings.projectAssetRole === 'string'
                  ? settings.projectAssetRole
                  : undefined,
        versionGroup:
            typeof payload.projectVersionGroup === 'string'
                ? payload.projectVersionGroup
                : typeof settings.projectVersionGroup === 'string'
                  ? settings.projectVersionGroup
                  : undefined,
        assetNote:
            typeof payload.projectAssetNote === 'string'
                ? payload.projectAssetNote
                : typeof settings.projectAssetNote === 'string'
                  ? settings.projectAssetNote
                  : undefined,
    };
}

export async function executeCanvasAgentUpdateNode(
    payload: CanvasAgentPayload,
    runtime: CanvasAgentUpdateNodeRuntime,
): Promise<CanvasAgentExecuteResult | null> {
    const rawNodeId = String(payload.nodeId || payload.id || '');
    if (!rawNodeId) return null;

    const targetNode = runtime.mutations.resolveNode(rawNodeId);
    if (!targetNode) {
        return {
            ok: false,
            nodeId: rawNodeId,
            error: `node not found: ${rawNodeId}`,
            hint: '请用 get_canvas_state 返回的节点 id（不要用 nodeName）',
        };
    }
    if (runtime.shouldProtectGeneratedNode(targetNode)) {
        return {
            ok: false,
            error: '重新设计轮禁止修改旧 gen-image 的 prompt；请 create_node(gen-image, forceNew:true) 新建节点。',
            hint: '用户要求换风格/重做，勿 update_node 旧方案',
        };
    }

    const nodeId = targetNode.id;
    const updates = buildDirectNodeUpdates(payload);
    let payloadForNode = payload;
    if (targetNode.type === 'input-image') {
        const imagePayload = await runtime.resolveInputImage(payload).catch(() => null);
        if (!imagePayload && runtime.hasInputImageAssets() && !requestedChatImageIndex(payload)) {
            const retryPayload = await runtime
                .resolveInputImage({ ...payload, imageIndex: 1 })
                .catch(() => null);
            if (retryPayload) payloadForNode = withResolvedInputImage(payload, retryPayload);
        } else if (imagePayload) {
            payloadForNode = withResolvedInputImage(payload, imagePayload);
        }
    }

    const explicitSettings = runtime.buildSettings(payloadForNode, targetNode.settings);
    const resolvedPrompt = resolveCanvasAgentNodePrompt(payloadForNode);
    const resolvedText = resolveCanvasAgentNodeText(payloadForNode, targetNode.type);
    if (resolvedPrompt && explicitSettings.text === resolvedPrompt) {
        delete explicitSettings.text;
    }
    if (resolvedText && explicitSettings.text === resolvedText && !resolvedPrompt) {
        delete explicitSettings.text;
    }
    const metadata = readAssetMetadata(payloadForNode);

    // Keep the mutation ref synchronous so a following run_generation sees the new prompt.
    const merged = runtime.mutations.commitNodes((previousNodes) =>
        previousNodes.map((node) => {
            if (node.id !== nodeId) return node;
            const next: CanvasNode = { ...node, ...updates };
            if (typeof payloadForNode.content === 'string' && payloadForNode.content) {
                next.content = payloadForNode.content;
            }
            if (typeof payloadForNode._contentAssetId === 'string') {
                next._contentAssetId = payloadForNode._contentAssetId;
            }
            if (resolvedText) next.content = resolvedText;
            if (resolvedPrompt) next.prompt = resolvedPrompt;
            next.settings = { ...(node.settings || {}), ...explicitSettings };
            if (metadata.role) {
                next.projectAssetRole = metadata.role as CanvasNode['projectAssetRole'];
            }
            if (metadata.versionGroup !== undefined) {
                next.projectVersionGroup = metadata.versionGroup;
            }
            if (metadata.assetNote !== undefined) {
                next.projectAssetNote = metadata.assetNote;
            }
            return next;
        }),
    );
    const updatedNode = merged.find((node) => node.id === nodeId);
    if (resolvedPrompt && (targetNode.type === 'gen-image' || targetNode.type === 'gen-video')) {
        applyAgentPromptToGenNodeEditor(nodeId, resolvedPrompt);
    }
    return {
        ok: true,
        nodeId,
        projectAssetRole: updatedNode?.projectAssetRole,
        projectVersionGroup: updatedNode?.projectVersionGroup,
        projectAssetNote: updatedNode?.projectAssetNote,
    };
}
