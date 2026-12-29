import type { CanvasNode } from '../../types';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import type { CanvasAgentMutationRuntime, CanvasAgentPayload } from './canvasAgentActionRuntime';
import { resolveCanvasAgentNodePrompt } from '../../utils/canvasAgentActionEnvelope';

/** Nodes whose generation lives inside their React component instead of the shared generate() pipeline. */
export const COMPONENT_RUN_NODE_TYPES = new Set(['jimeng-super-resolution', 'virtual-try-on', 'video-relight', 'topaz-upscale']);
/** Timestamp of a run request the component has not consumed yet; cleared when the run finishes. */
export const AGENT_RUN_PENDING_KEY = '_agentRunPending';
/** Pending requests older than this are ignored so a stale flag never starts a paid run later. */
export const AGENT_RUN_PENDING_TTL_MS = 120000;

export const isComponentRunNode = (node: Pick<CanvasNode, 'type'> | undefined | null) =>
    Boolean(node && COMPONENT_RUN_NODE_TYPES.has(node.type));

export const componentRunOutput = (node: CanvasNode | undefined) =>
    typeof node?.content === 'string' ? node.content.trim() : '';

interface ComponentRunRuntime {
    mutations: Pick<CanvasAgentMutationRuntime, 'commitNodes' | 'resolveNode'>;
    buildSettings: (payload: CanvasAgentPayload, current?: Record<string, unknown>) => Record<string, unknown>;
}

/** Applies inline prompt/settings and marks the node for its component to run. */
export function executeCanvasAgentComponentRun(payload: CanvasAgentPayload, runtime: ComponentRunRuntime): CanvasAgentExecuteResult {
    const node = runtime.mutations.resolveNode(String(payload.nodeId || payload.id || ''));
    if (!node || !isComponentRunNode(node)) return { ok: false, error: 'component_run_unavailable' };
    if (node.isGenerating || node.settings?.[AGENT_RUN_PENDING_KEY]) {
        return { ok: false, nodeId: node.id, error: 'node_busy: 此节点已有任务，请等待或创建新节点' };
    }
    const settings = runtime.buildSettings(payload, node.settings);
    const prompt = resolveCanvasAgentNodePrompt(payload);
    runtime.mutations.commitNodes((nodes) => nodes.map((item) => item.id === node.id ? {
        ...item,
        ...(prompt ? { prompt } : {}),
        errorMsg: '',
        settings: { ...item.settings, ...settings, [AGENT_RUN_PENDING_KEY]: Date.now() },
    } : item));
    return { ok: true, nodeId: node.id, submittedNodeIds: [node.id], hint: '已请求节点运行，组件挂载后开始生成' };
}

/** Outcome of a component run, judged from the node itself because these runs create no runtime task. */
export function readComponentRunOutcome(node: CanvasNode | undefined, outputBefore: string):
    { status: 'running' } | { status: 'completed' } | { status: 'failed'; error: string } {
    if (!node) return { status: 'failed', error: 'node_removed: 节点已移除，无法核验结果' };
    // Jimeng CLI may accept a job and finish it later; jimengPending marks that accepted-but-unfinished state.
    if (node.isGenerating || node.settings?.[AGENT_RUN_PENDING_KEY] || node.settings?.jimengPending) return { status: 'running' };
    const output = componentRunOutput(node);
    if (output && output !== outputBefore) return { status: 'completed' };
    return { status: 'failed', error: String(node.errorMsg || '').trim() || 'no_new_output: 运行结束但没有新结果，请检查节点输入和接口配置' };
}
