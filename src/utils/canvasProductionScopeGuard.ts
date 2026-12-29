import type { SafeCanvasAgentState } from './canvasAgentBridgeState';
import type { ProductionScope } from './productionRun';

type UnknownRecord = Record<string, unknown>;

export type ProductionScopeViolation = {
    outsideNodeIds: string[];
    labels: string[];
};

function record(value: unknown): UnknownRecord {
    return value && typeof value === 'object' && !Array.isArray(value)
        ? value as UnknownRecord
        : {};
}

function mergedPayload(row: UnknownRecord): UnknownRecord {
    return { ...row, ...record(row.payload) };
}

function stringId(value: unknown): string {
    return typeof value === 'string' ? value.trim() : '';
}

function actionNodeIds(action: string, payload: UnknownRecord, existingIds: Set<string>): string[] {
    const nodeId = stringId(payload.nodeId || payload.id);
    if (action === 'gen_image') {
        return [
            stringId(record(payload.revisionOf).nodeId),
            ...(Array.isArray(payload.references) ? payload.references.map((ref) => stringId(record(ref).nodeId)) : []),
            ...(Array.isArray(payload.referenceNodeIds) ? payload.referenceNodeIds.map(stringId) : []),
        ].filter(Boolean);
    }
    if (action === 'create_node' || action === 'create_gen_image') {
        // A normal create is inside the run by definition. An explicit existing id is an update/reuse.
        return nodeId && existingIds.has(nodeId) ? [nodeId] : [];
    }
    if (action === 'update_node' || action === 'delete_node' || action === 'run_generation' || action === 'execute_node') {
        return nodeId ? [nodeId] : [];
    }
    if (action === 'connect_nodes') {
        return [
            stringId(payload.from || payload.fromNodeId),
            stringId(payload.to || payload.toNodeId),
        ].filter(Boolean);
    }
    if (action === 'connect_multi_refs') {
        return [
            ...(Array.isArray(payload.fromNodes) ? payload.fromNodes.map(stringId) : []),
            stringId(payload.to || payload.toNodeId || payload.nodeId),
        ].filter(Boolean);
    }
    if (action === 'create_image_series') {
        const referenceId = stringId(payload.referenceNodeId || payload.referenceId || payload.from);
        return referenceId ? [referenceId] : [];
    }
    return [];
}

export function planProductionScopeViolation(input: {
    scope: ProductionScope;
    action: string;
    payload: UnknownRecord;
    state: SafeCanvasAgentState;
    allowedNodeIds?: Iterable<string>;
}): ProductionScopeViolation | null {
    if (input.scope.kind === 'project') return null;
    const existingIds = new Set(input.state.nodes.map((node) => node.id));
    const allowed = new Set([
        ...input.scope.nodeIds,
        ...(input.allowedNodeIds ? [...input.allowedNodeIds] : []),
    ]);
    let candidates: string[] = [];

    if (input.action === 'cleanup_orphan_nodes') {
        candidates = [...existingIds];
    } else if (input.action === 'batch_actions' && Array.isArray(input.payload.actions)) {
        candidates = input.payload.actions.flatMap((item) => {
            const row = record(item);
            return actionNodeIds(stringId(row.action), mergedPayload(row), existingIds);
        });
    } else {
        candidates = actionNodeIds(input.action, input.payload, existingIds);
    }

    const outsideNodeIds = [...new Set(candidates)]
        .filter((id) => existingIds.has(id) && !allowed.has(id))
        .slice(0, 24);
    if (outsideNodeIds.length === 0) return null;
    const labels = outsideNodeIds.map((id) => {
        const node = input.state.nodes.find((item) => item.id === id);
        return String(node?.nodeName || node?.type || id);
    });
    return { outsideNodeIds, labels };
}
