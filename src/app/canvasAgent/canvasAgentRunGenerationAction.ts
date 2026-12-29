import type { CanvasNode } from '../../types';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import type {
    CanvasAgentMutationRuntime,
    CanvasAgentPayload,
} from './canvasAgentActionRuntime';
import { buildCanvasAgentSettings } from './canvasAgentSettings';
import { buildThreeDNodeRequest } from '../../features/threeD/threeDInputs';
import { isTripoH3, validateThreeDGeneration } from '../../features/threeD/threeDModel';
import {
    isCanvasAgentRunnableNode,
    isCanvasAgentVideoWaitingForPlayback,
    prepareCanvasAgentRunGeneration,
    type CanvasAgentRunGenerationPolicyRuntime,
} from './canvasAgentRunGenerationPolicy';

export interface CanvasAgentRunGenerationRuntime
    extends Omit<CanvasAgentRunGenerationPolicyRuntime, 'mutations'> {
    mutations: CanvasAgentMutationRuntime;
    tryEnqueue: (nodeId: string) => { status?: string } | null;
    hasQueueDispatcher?: () => boolean;
    addActiveDispatch: (nodeId: string) => void;
    removeActiveDispatch: (nodeId: string) => void;
    noteGenerationStarted: (nodeId: string) => void;
    setGeneratingVisual: (nodeId: string, generating: boolean) => void;
    markNodeGenerating: (nodeId: string) => void;
    scheduleDelay: (callback: () => void, delayMs: number) => void;
    mergeGenerationPreferences: (
        settings: Record<string, unknown>,
    ) => Record<string, unknown>;
    generate: (node: CanvasNode) => unknown;
    executeNode: (nodeId: string) => unknown;
    error: (...args: unknown[]) => void;
    assertCurrent?: () => void;
}

function mergeLatestGenerationSettings(
    latest: CanvasNode,
    runtime: CanvasAgentRunGenerationRuntime,
): Record<string, unknown> {
    let settings = runtime.mergeGenerationPreferences({
        ...latest.settings,
        _autoCreatedPreviewId: undefined,
    });
    if (settings !== latest.settings) {
        const patched = runtime.mutations.commitNodes((previous) =>
            previous.map((node) => {
                if (node.id !== latest.id) return node;
                const nextSettings = runtime.mergeGenerationPreferences({
                    ...node.settings,
                    _autoCreatedPreviewId: undefined,
                });
                settings = nextSettings;
                return { ...node, settings: nextSettings };
            }),
        );
        const patchedNode = patched.find((node) => node.id === latest.id);
        if (patchedNode?.settings) settings = patchedNode.settings;
    }
    return settings;
}

function dispatchLatestCanvasAgentNode(
    nodeId: string,
    rawNodeId: string,
    payload: CanvasAgentPayload,
    runtime: CanvasAgentRunGenerationRuntime,
): CanvasAgentExecuteResult {
    const latest = runtime.mutations.getNodes().find((node) => node.id === nodeId);
    if (!latest) {
        runtime.removeActiveDispatch(nodeId);
        runtime.setGeneratingVisual(nodeId, false);
        runtime.warn('[CanvasAgent] run_generation skipped, node not found:', nodeId);
        return {
            ok: false,
            nodeId,
            error: `generation dispatch failed, node not found: ${nodeId}`,
        };
    }
    if (isCanvasAgentVideoWaitingForPlayback(latest, payload)) {
        runtime.removeActiveDispatch(nodeId);
        runtime.setGeneratingVisual(nodeId, false);
        runtime.warn('[CanvasAgent] 跳过 run_generation：分镜视频等待用户在画布点击播放');
        return {
            ok: false,
            nodeId,
            error: '分镜视频等待用户在画布点击播放',
        };
    }
    if (!isCanvasAgentRunnableNode(latest)) {
        try {
            void runtime.executeNode(nodeId);
            runtime.removeActiveDispatch(nodeId);
            return { ok: true, nodeId, hint: '已调用节点执行流程' };
        } catch (error) {
            runtime.removeActiveDispatch(nodeId);
            runtime.setGeneratingVisual(nodeId, false);
            return {
                ok: false,
                nodeId,
                error: error instanceof Error ? error.message : String(error),
            };
        }
    }

    const settings = mergeLatestGenerationSettings(latest, runtime);
    try {
        const generationRun = runtime.generate({ ...latest, settings });
        if (generationRun === undefined) {
            runtime.removeActiveDispatch(nodeId);
            runtime.setGeneratingVisual(nodeId, false);
            return {
                ok: false,
                nodeId,
                error: 'generation_prompt_missing',
                hint: '提示词还没写到画布节点上，未进入生产队列。请先把具体画面 prompt 写入该节点再发送。',
            };
        }
        void Promise.resolve(generationRun)
            .catch((error) => {
                runtime.error('[CanvasAgent] run_generation failed:', nodeId, error);
            })
            .finally(() => runtime.removeActiveDispatch(nodeId));
        return {
            ok: true,
            nodeId,
            submittedNodeIds: [nodeId],
            workflowComplete: true,
            hint:
                rawNodeId !== nodeId
                    ? `已按 nodeName 解析并触发生成（${rawNodeId} → ${nodeId}）`
                    : '已调用真实生成流程，正在创建生产任务',
        };
    } catch (error) {
        runtime.removeActiveDispatch(nodeId);
        runtime.setGeneratingVisual(nodeId, false);
        return {
            ok: false,
            nodeId,
            error: error instanceof Error ? error.message : String(error),
            hint: '生成流程未能启动',
        };
    }
}

export async function executeCanvasAgentRunGeneration(
    payload: CanvasAgentPayload,
    runtime: CanvasAgentRunGenerationRuntime,
): Promise<CanvasAgentExecuteResult | null> {
    const target = runtime.mutations.resolveNode(String(payload.nodeId || payload.id || ''));
    if (target?.type === 'gen-3d' && target.isGenerating) {
        return { ok: false, nodeId: target.id, error: 'node_busy: 该 3D 节点正在生成' };
    }
    const explicitSettings = buildCanvasAgentSettings(payload, target?.settings);
    const preparation = prepareCanvasAgentRunGeneration(payload, runtime);
    if (preparation.kind === 'complete') {
        const litId = preparation.result?.nodeId || preparation.result?.submittedNodeIds?.[0];
        if (preparation.result?.ok && litId) {
            runtime.noteGenerationStarted(litId);
            runtime.setGeneratingVisual(litId, true);
            runtime.markNodeGenerating(litId);
        }
        return preparation.result;
    }
    const { nodeId, rawNodeId } = preparation;
    if (target?.type === 'gen-3d') {
        const nodes = runtime.mutations.getNodes();
        const latest = nodes.find(node => node.id === nodeId) || target;
        const settings = { ...latest.settings, ...explicitSettings };
        const request = buildThreeDNodeRequest({ ...latest, settings }, runtime.mutations.getConnections(), nodes);
        if (settings.model && settings.model !== request.model && !isTripoH3(String(settings.model))) {
            return { ok: false, nodeId, error: 'unsupported_3d_model: 请使用 gen-3d 支持的模型 ID' };
        }
        const valid = validateThreeDGeneration(request);
        if (!valid.ok) return { ok: false, nodeId, error: valid.message };
    }
    if (Object.keys(explicitSettings).length) {
        runtime.mutations.commitNodes(nodes => nodes.map(node => node.id === nodeId
            ? { ...node, settings: runtime.mergeGenerationPreferences({ ...node.settings, ...explicitSettings }) }
            : node));
    }
    runtime.noteGenerationStarted(nodeId);
    runtime.setGeneratingVisual(nodeId, true);
    runtime.markNodeGenerating(nodeId);
    if (runtime.hasQueueDispatcher?.() && runtime.tryEnqueue(nodeId)) {
        return { ok: true, nodeId, submittedNodeIds: [nodeId], workflowComplete: true,
            hint: '已进入本地生产队列，等待生成结果' };
    }
    runtime.addActiveDispatch(nodeId);
    return new Promise<CanvasAgentExecuteResult>((resolveDispatch) => {
        runtime.scheduleDelay(() => {
            try {
                runtime.assertCurrent?.();
                resolveDispatch(
                    dispatchLatestCanvasAgentNode(
                        nodeId,
                        rawNodeId,
                        preparation.payload,
                        runtime,
                    ),
                );
            } catch (error) {
                runtime.removeActiveDispatch(nodeId);
                resolveDispatch({ ok: false, nodeId, error: error instanceof Error ? error.message : String(error) });
            }
        }, 40);
    });
}
