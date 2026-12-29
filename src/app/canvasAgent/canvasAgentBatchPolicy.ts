import type { CanvasNode } from '../../types';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import { resolveCanvasAgentActionPayload } from '../../utils/canvasAgentActionEnvelope';
import {
    createAgentNodeIdContext,
    resolveAgentPayloadNodeIds,
    updateAgentNodeIdContext,
    type AgentNodeIdContext,
} from '../../utils/canvasAgentNodeIdResolve';
import type { CanvasAgentPayload } from './canvasAgentActionRuntime';

/** Existing empty generators may be fallback targets, never NEW_NODE_n entries. */
export function createCanvasAgentBatchContext(nodes: readonly CanvasNode[]): AgentNodeIdContext {
    const context = createAgentNodeIdContext();
    for (const node of nodes) {
        if (node.type !== 'gen-image' && node.type !== 'gen-video') continue;
        if (String(node.content || '').trim() || node.isGenerating) continue;
        context.lastGenNodeId = node.id;
        if (!context.lastNodeId) context.lastNodeId = node.id;
        const prompt = String(node.prompt || '').trim();
        if (prompt) context.promptByNodeId[node.id] = prompt;
    }
    return context;
}

export function doesCanvasAgentActionGenerate(action: string, payload: CanvasAgentPayload): boolean {
    if (['gen_image', 'run_generation', 'execute_node', 'create_image_series', 'create_gen_image'].includes(action)) {
        return true;
    }
    if (action === 'create_node') return payload.run === true || payload.agentForceRun === true;
    if (action !== 'batch_actions' || !Array.isArray(payload.actions)) return false;
    return payload.actions.some((raw) => {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
        const row = raw as CanvasAgentPayload;
        const subAction = String(row.action || '').trim();
        // Nested batches are rejected by validation; don't recursively walk untrusted input.
        return subAction !== 'batch_actions' &&
            doesCanvasAgentActionGenerate(subAction, resolveCanvasAgentActionPayload(row));
    });
}

export function resolveCanvasAgentBatchStep(
    action: string,
    rawPayload: CanvasAgentPayload,
    context: AgentNodeIdContext,
    nodes: CanvasNode[],
): { payload: CanvasAgentPayload; unresolved: string[] } {
    const resolved = resolveAgentPayloadNodeIds(rawPayload, context, { nodes });
    if (resolved.unresolved.length) return resolved;
    let payload = resolved.payload;
    if (['gen_image', 'run_generation', 'execute_node', 'update_node', 'select_node'].includes(action)) {
        if (!String(payload.nodeId || payload.id || '').trim()) {
            const id = context.lastGenNodeId ||
                context.createdGenNodeIds[context.createdGenNodeIds.length - 1] ||
                context.lastNodeId || context.createdNodeIds[context.createdNodeIds.length - 1];
            if (id) payload = { ...payload, nodeId: id, id };
        }
    }
    if (action === 'connect_nodes' &&
        (!String(payload.to || payload.toNodeId || '').trim() ||
            !String(payload.from || payload.fromNodeId || '').trim())) {
        const from = String(payload.from || payload.fromNodeId || '').trim() ||
            context.lastInputNodeId || context.createdNodeIds[0];
        const to = String(payload.to || payload.toNodeId || '').trim() ||
            context.lastGenNodeId || context.createdGenNodeIds[context.createdGenNodeIds.length - 1];
        if (from && to) payload = { ...payload, from, to, fromNodeId: from, toNodeId: to };
    }
    return { payload, unresolved: [] };
}

export function resolveCanvasAgentGenerationQuota(payload: CanvasAgentPayload): number | null {
    const value = Number(payload.maxGenerationRuns);
    return Number.isFinite(value) && value >= 0 ? Math.floor(value) : null;
}

export function updateCanvasAgentBatchContext(
    context: AgentNodeIdContext,
    action: string,
    payload: CanvasAgentPayload,
    result: CanvasAgentExecuteResult,
    nodes: CanvasNode[],
): void {
    if (!result.ok) return;
    if (action === 'create_image_series') {
        const ids = result.nodeIds || (result.nodeId ? [result.nodeId] : []);
        const nodesById = new Map(nodes.map((node) => [node.id, node]));
        for (const id of ids) {
            const node = nodesById.get(id);
            if (!node) continue;
            const createdPayload = { type: node.type };
            updateAgentNodeIdContext(context, 'execute_canvas_action', { action: 'create_node' },
                { ok: true, nodeId: id }, () => createdPayload);
        }
        return;
    }
    const normalizedAction = (action === 'gen_image' || action === 'create_gen_image') ? 'create_node'
        : action === 'execute_node' ? 'run_generation' : action;
    const normalizedPayload = (action === 'gen_image' || action === 'create_gen_image')
        ? { ...payload, type: payload.type || 'gen-image' } : payload;
    updateAgentNodeIdContext(context, 'execute_canvas_action', { action: normalizedAction },
        { ok: true, nodeId: result.nodeId, targetNodeId: result.nodeId }, () => normalizedPayload);
}

/** The remaining quota applies to series items too, not only individual actions. */
export function limitCanvasAgentBatchGeneration(
    action: string,
    payload: CanvasAgentPayload,
    remaining: number | null,
): CanvasAgentPayload | null {
    if (remaining == null || !doesCanvasAgentActionGenerate(action, payload)) return payload;
    if (remaining <= 0) return null;
    if (action !== 'create_image_series') return payload;
    const key = ['prompts', 'items', 'variants', 'regions'].find((name) => Array.isArray(payload[name]));
    if (!key) return payload;
    return { ...payload, [key]: (payload[key] as unknown[]).slice(0, remaining) };
}
