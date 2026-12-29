import type { CanvasNode } from '../../types';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import type { CanvasAgentMutationRuntime } from './canvasAgentActionRuntime';

export function markCanvasAgentNodeGenerating(
    runtime: Pick<CanvasAgentMutationRuntime, 'commitNodes'>,
    nodeId: string,
): void {
    runtime.commitNodes((previous) => {
        const index = previous.findIndex((node) => node.id === nodeId);
        if (index < 0 || previous[index].isGenerating) return previous;
        const node = previous[index];
        const settings = { ...(node.settings || {}) };
        const next = previous.slice();
        next[index] = {
            ...node,
            isGenerating: true,
            errorMsg: undefined,
            settings: {
                ...settings,
                isGenerating: true,
                progress: Math.max(5, Number(settings.progress) || 0),
                error: null,
            },
        };
        return next;
    });
}

export interface CanvasAgentGenerationDispatchRuntime {
    tryEnqueue: (nodeId: string) => { status?: string } | boolean | null;
    hasQueueDispatcher?: () => boolean;
    addActiveDispatch: (nodeId: string) => void;
    removeActiveDispatch: (nodeId: string) => void;
    noteGenerationStarted: (nodeId: string) => void;
    setGeneratingVisual: (nodeId: string, generating: boolean) => void;
    markNodeGenerating: (nodeId: string) => void;
    scheduleFrame: (callback: () => void) => void;
    generate: (node: CanvasNode) => unknown;
}

export async function dispatchCanvasAgentCreatedNodeGeneration(
    node: CanvasNode,
    result: CanvasAgentExecuteResult,
    runtime: CanvasAgentGenerationDispatchRuntime,
): Promise<CanvasAgentExecuteResult> {
    const nodeId = node.id;
    runtime.noteGenerationStarted(nodeId);
    runtime.setGeneratingVisual(nodeId, true);
    runtime.markNodeGenerating(nodeId);
    if (runtime.hasQueueDispatcher?.() && runtime.tryEnqueue(nodeId)) {
        return { ...result, submittedNodeIds: [nodeId], workflowComplete: true,
            hint: '已进入本地生产队列，等待生成结果' };
    }
    runtime.addActiveDispatch(nodeId);
    let dispatched = false;
    await new Promise<void>((resolveDispatch) => {
        runtime.scheduleFrame(() => {
            try {
                const generationRun = runtime.generate(node);
                if (generationRun === undefined) {
                    runtime.removeActiveDispatch(nodeId);
                    runtime.setGeneratingVisual(nodeId, false);
                    resolveDispatch();
                    return;
                }
                dispatched = true;
                void Promise.resolve(generationRun)
                    .catch((error) => {
                        console.error(
                            '[CanvasAgent] create_node generation failed:',
                            nodeId,
                            error,
                        );
                    })
                    .finally(() => runtime.removeActiveDispatch(nodeId));
            } catch (error) {
                runtime.removeActiveDispatch(nodeId);
                runtime.setGeneratingVisual(nodeId, false);
                console.error(
                    '[CanvasAgent] create_node generation dispatch failed:',
                    nodeId,
                    error,
                );
            }
            resolveDispatch();
        });
    });

    return dispatched
        ? {
              ...result,
              submittedNodeIds: [nodeId],
              workflowComplete: true,
          }
        : {
              ok: false,
              nodeId,
              error: '生成流程未能启动',
          };
}
