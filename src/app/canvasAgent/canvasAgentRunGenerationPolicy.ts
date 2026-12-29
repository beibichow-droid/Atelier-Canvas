import type { CanvasNode } from '../../types';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import { resolveCanvasAgentNodePrompt } from '../../utils/canvasAgentActionEnvelope';
import type {
    CanvasAgentMutationRuntime,
    CanvasAgentPayload,
} from './canvasAgentActionRuntime';

type RunGenerationPolicyMutations = Pick<
    CanvasAgentMutationRuntime,
    'commitNodes' | 'getNodes' | 'resolveNode'
>;

export interface CanvasAgentRunGenerationPolicyRuntime {
    mutations: RunGenerationPolicyMutations;
    hasActiveDispatch: (nodeId: string) => boolean;
    hasActiveHistoryTask: (nodeId: string) => boolean;
    warn: (...args: unknown[]) => void;
}

export type CanvasAgentRunGenerationPreparation =
    | {
          kind: 'complete';
          result: CanvasAgentExecuteResult | null;
      }
    | {
          kind: 'ready';
          nodeId: string;
          rawNodeId: string;
          payload: CanvasAgentPayload;
      };

export const TRACKED_GENERATION_TYPES = new Set(['gen-image', 'gen-video', 'gen-3d', 'gen-music', 'gen-speech', 'motion-control']);

const RUNNABLE_AGENT_NODE_TYPES = new Set([
    ...TRACKED_GENERATION_TYPES,
    'generate-character-image',
    'generate-scene-image',
    'generate-character-video',
    'generate-scene-video',
]);

const PROMPT_REQUIRED_NODE_TYPES = new Set([
    'gen-image',
    'gen-video',
    'generate-character-image',
    'generate-scene-image',
]);

export function isCanvasAgentRunnableNode(node: CanvasNode): boolean {
    return RUNNABLE_AGENT_NODE_TYPES.has(node.type);
}

export function isCanvasAgentVideoWaitingForPlayback(
    node: CanvasNode,
    payload: CanvasAgentPayload,
): boolean {
    return node.type === 'gen-video' &&
        node.settings?._agentAwaitUserPlay === true &&
        payload.agentForceVideoRun !== true;
}

function missingNodeResult(rawNodeId: string): CanvasAgentExecuteResult {
    return {
        ok: false,
        nodeId: rawNodeId,
        error: `node not found: ${rawNodeId}`,
        hint: /\{\{.*\}\}/.test(rawNodeId)
            ? 'nodeId 含未解析占位符；请用 get_canvas_state 或上一轮 create_node 返回的真实 id'
            : '请用 get_canvas_state 返回的节点 id（不要用 nodeName）',
    };
}

function readNodePrompt(node: CanvasNode): string {
    return String(node.prompt || '').trim() ||
        String((node.settings as Record<string, unknown> | undefined)?.text || '').trim();
}

export function readUsableCanvasAgentPrompt(
    node?: CanvasNode | null,
    payload?: CanvasAgentPayload,
    minLength = 8,
): string {
    const fromPayload = payload ? resolveCanvasAgentNodePrompt(payload) : undefined;
    const prompt = String(fromPayload || (node ? readNodePrompt(node) : '') || '').trim();
    return prompt.length >= minLength ? prompt : '';
}

function commitNodePrompt(
    nodeId: string,
    prompt: string,
    runtime: CanvasAgentRunGenerationPolicyRuntime,
): CanvasNode | undefined {
    const merged = runtime.mutations.commitNodes((previous) =>
        previous.map((node) =>
            node.id === nodeId ? { ...node, prompt } : node,
        ),
    );
    return merged.find((node) => node.id === nodeId);
}

export function prepareCanvasAgentRunGeneration(
    payload: CanvasAgentPayload,
    runtime: CanvasAgentRunGenerationPolicyRuntime,
): CanvasAgentRunGenerationPreparation {
    const rawNodeId = String(payload.nodeId || payload.id || '');
    if (!rawNodeId) return { kind: 'complete', result: null };
    const target = runtime.mutations.resolveNode(rawNodeId);
    if (!target) return { kind: 'complete', result: missingNodeResult(rawNodeId) };
    const nodeId = target.id;
    if (!isCanvasAgentRunnableNode(target)) {
        return {
            kind: 'complete',
            result: {
                ok: false,
                nodeId,
                error: `run_generation target must be a generation node, got ${target.type}`,
                hint: '请先创建 gen-image、gen-video 或 gen-3d 节点并连入参考图。',
            },
        };
    }
    if (runtime.hasActiveDispatch(nodeId) || runtime.hasActiveHistoryTask(nodeId)) {
        runtime.warn('[CanvasAgent] run_generation skipped, already generating:', nodeId);
        return {
            kind: 'complete',
            result: {
                ok: true,
                nodeId,
                submittedNodeIds: [nodeId],
                hint: '检测到该节点已有真实生成任务，已跳过重复提交',
            },
        };
    }

    const inlinePrompt = resolveCanvasAgentNodePrompt(payload);
    let nodeForGenerate = runtime.mutations.getNodes().find((node) => node.id === nodeId) || target;
    const existingPrompt = readNodePrompt(nodeForGenerate);
    const promptToApply = inlinePrompt || existingPrompt;
    if (PROMPT_REQUIRED_NODE_TYPES.has(target.type) && promptToApply.length < 8) {
        return {
            kind: 'complete',
            result: {
                ok: false,
                nodeId,
                error: 'generation_prompt_missing',
                hint: '未写入提示词，不能发送生成任务。先 update_node 写出具体画面 prompt，再 run_generation。',
            },
        };
    }
    if (
        inlinePrompt &&
        (target.type === 'gen-image' || target.type === 'gen-video' || target.type === 'gen-3d') &&
        inlinePrompt !== existingPrompt
    ) {
        nodeForGenerate = commitNodePrompt(nodeId, inlinePrompt, runtime) || target;
    } else if (PROMPT_REQUIRED_NODE_TYPES.has(target.type) && !existingPrompt && promptToApply) {
        nodeForGenerate = commitNodePrompt(nodeId, promptToApply, runtime) || target;
    }
    if (isCanvasAgentVideoWaitingForPlayback(nodeForGenerate, payload)) {
        runtime.warn('[CanvasAgent] 跳过 run_generation：分镜视频等待用户在画布点击播放');
        return { kind: 'complete', result: null };
    }
    return { kind: 'ready', nodeId, rawNodeId, payload };
}
