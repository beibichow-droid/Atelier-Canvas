import type { CanvasNode } from '../../types';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import { createNode } from '../../utils/nodeFactory';
import type {
    CanvasAgentMutationRuntime,
    CanvasAgentPayload,
} from './canvasAgentActionRuntime';
import { advanceCanvasAgentGenLayout } from '../../utils/canvasAgentAutoLayout';
import {
    prepareCanvasAgentCreateNode,
    type CanvasAgentCreateAction,
    type CanvasAgentCreateNodePlan,
    type CanvasAgentCreateNodePolicyRuntime,
} from './canvasAgentCreateNodePolicy';
import {
    dispatchCanvasAgentCreatedNodeGeneration,
    type CanvasAgentGenerationDispatchRuntime,
} from './canvasAgentGenerationDispatch';
import { applyAgentPromptToGenNodeEditor } from '../../utils/genNodePromptContentEditable';
import { readUsableCanvasAgentPrompt } from './canvasAgentRunGenerationPolicy';
import { findCanvasImageNodeForPayload } from '../../utils/canvasAgentInputImageReuse';
import { isCanvasAgentInputAudioPayload } from './canvasAgentInputAudio';

export interface CanvasAgentCreateNodeRuntime
    extends Omit<CanvasAgentCreateNodePolicyRuntime, 'mutations'> {
    mutations: CanvasAgentMutationRuntime;
    markSessionCreatedGeneratedNode: (nodeId: string) => void;
    selectNode: (nodeId: string) => void;
    generation: CanvasAgentGenerationDispatchRuntime;
}

const GENERATED_NODE_TYPES = new Set(['gen-image', 'gen-video', 'gen-3d']);

function applyNodePayload(
    node: CanvasNode,
    plan: CanvasAgentCreateNodePlan,
): CanvasNode {
    const next = { ...node };
    if (typeof plan.payload.x === 'number') next.x = plan.payload.x;
    else if (!node.x) next.x = plan.position.x;
    if (typeof plan.payload.y === 'number') next.y = plan.payload.y;
    else if (!node.y) next.y = plan.position.y;
    if (plan.normalizeMediaNodeSize) {
        next.width = plan.size.width;
        next.height = plan.size.height;
    } else {
        if (typeof plan.payloadForNode.width === 'number') {
            next.width = plan.payloadForNode.width;
        }
        if (typeof plan.payloadForNode.height === 'number') {
            next.height = plan.payloadForNode.height;
        }
    }
    if (plan.resolvedText) next.content = plan.resolvedText;
    else if (typeof plan.payloadForNode.content === 'string') {
        next.content = plan.payloadForNode.content;
    }
    if (plan.resolvedPrompt) next.prompt = plan.resolvedPrompt;
    else if (typeof plan.payloadForNode.prompt === 'string' && plan.payloadForNode.prompt.trim()) {
        next.prompt = plan.payloadForNode.prompt;
    }
    if (typeof plan.payloadForNode.previewType === 'string') {
        next.previewType = plan.payloadForNode.previewType as CanvasNode['previewType'];
    }
    if (typeof plan.payloadForNode._contentAssetId === 'string') {
        next._contentAssetId = plan.payloadForNode._contentAssetId;
    }
    return next;
}

function commitCanvasAgentCreateNode(
    plan: CanvasAgentCreateNodePlan,
    runtime: CanvasAgentCreateNodeRuntime,
): { node: CanvasNode | null; result: CanvasAgentExecuteResult } {
    let committedNode: CanvasNode | null = null;
    if (plan.existingNode) {
        runtime.mutations.commitNodes((previousNodes) =>
            previousNodes.map((node) => {
                if (node.id !== plan.id) return node;
                const next = applyNodePayload(node, plan);
                next.settings = runtime.mergeGenerationPreferences({
                    ...(node.settings || {}),
                    ...plan.settings,
                });
                committedNode = next;
                return next;
            }),
        );
    } else {
        const merged = runtime.mutations.commitNodes((previousNodes) => {
            const base = createNode(
                plan.id,
                plan.type,
                plan.position.x,
                plan.position.y,
                plan.imagePayload?.nodeName || plan.nodeName,
                plan.settings,
                previousNodes,
            );
            const next = applyNodePayload(base, plan);
            committedNode = next;
            return [...previousNodes, next];
        });
        committedNode = merged.find((node) => node.id === plan.id) || committedNode;
    }

    if (GENERATED_NODE_TYPES.has(plan.type)) {
        runtime.markSessionCreatedGeneratedNode(plan.id);
        if (committedNode) advanceCanvasAgentGenLayout(runtime.layoutState, committedNode);
        const createdPrompt = String(committedNode?.prompt || plan.resolvedPrompt || '').trim();
        if (createdPrompt) applyAgentPromptToGenNodeEditor(plan.id, createdPrompt);
    }
    const hint = plan.existingNode
        ? plan.type === 'input-image'
            ? '画布已有相同参考图 input-image，已复用而非重复上传'
            : runtime.forceNewGeneratedNode && plan.type === 'gen-image'
              ? '用户要求重新设计：请 create_node(gen-image, forceNew:true) 创建新节点并写全新 prompt'
              : '节点已存在，已更新而非重复创建'
        : undefined;
    return {
        node: committedNode,
        result: {
            ok: true,
            nodeId: plan.id,
            reused: Boolean(plan.existingNode),
            ...(hint ? { hint } : {}),
        },
    };
}

function removeLegacySequenceConnections(
    plan: CanvasAgentCreateNodePlan,
    runtime: CanvasAgentCreateNodeRuntime,
): void {
    if (plan.existingNode || !GENERATED_NODE_TYPES.has(plan.type)) return;
    runtime.mutations.commitConnections((previous) => {
        const next = previous.filter(
            (connection) => connection.inputType !== 'agent_sequence',
        );
        return next.length === previous.length ? previous : next;
    });
}

function shouldAutoRun(plan: CanvasAgentCreateNodePlan, node: CanvasNode | null): node is CanvasNode {
    if (!node || plan.payload.skipAutoRun === true) return false;
    const waitingForVideoPlay =
        plan.type === 'gen-video' &&
        (plan.settings._agentAwaitUserPlay === true ||
            plan.settings._agentPipelineVideo === true) &&
        plan.payload.agentForceVideoRun !== true;
    if (waitingForVideoPlay) return false;
    if (!(plan.payload.run === true || plan.action === 'create_gen_image')) return false;
    if (GENERATED_NODE_TYPES.has(plan.type) && !readUsableCanvasAgentPrompt(node, plan.payload, 1)) {
        return false;
    }
    return true;
}

export async function executeCanvasAgentCreateNode(
    action: CanvasAgentCreateAction,
    payload: CanvasAgentPayload,
    runtime: CanvasAgentCreateNodeRuntime,
): Promise<CanvasAgentExecuteResult> {
    // An image already on the canvas is connected by its node id; uploading it again only duplicates it.
    if (
        String(payload.type || '').trim() === 'input-image' &&
        payload.forceNew !== true &&
        !String(payload.id || payload.nodeId || '').trim()
    ) {
        const existing = findCanvasImageNodeForPayload(runtime.mutations.getNodes(), payload);
        if (existing) {
            return {
                ok: true,
                nodeId: existing.id,
                reused: true,
                hint: `画布上已有这张图（${existing.type} ${existing.id}），已直接复用，未重新上传。请用这个 nodeId 连线。`,
            };
        }
    }
    const plan = await prepareCanvasAgentCreateNode(action, payload, runtime);
    if (plan.type === 'input-image' && !plan.imagePayload && isCanvasAgentInputAudioPayload(plan.type, payload)) {
        // A raw blob/data source would be saved as an empty node once the session URL expires.
        return {
            ok: false,
            error: 'input_audio_unavailable',
            hint: '音频文件读取或上传失败，未创建节点。请确认 content 是可读的本地路径、data:audio 或 https 音频地址后重试。',
        };
    }
    if (
        plan.type === 'input-image' &&
        !plan.imagePayload &&
        !String(plan.payloadForNode.content || plan.payload.content || '').trim()
    ) {
        return {
            ok: false,
            error: 'input_image_asset_missing',
            hint: '本轮附件没有解析成参考图。请用对话里的用户上传图创建 input-image（imageIndex/assetId），不要用画布上的 Generated 成片冒充参考。',
        };
    }
    const committed = commitCanvasAgentCreateNode(plan, runtime);
    removeLegacySequenceConnections(plan, runtime);
    if (payload.select === true) runtime.selectNode(plan.id);
    if (!shouldAutoRun(plan, committed.node)) return committed.result;
    return dispatchCanvasAgentCreatedNodeGeneration(
        committed.node,
        committed.result,
        runtime.generation,
    );
}
