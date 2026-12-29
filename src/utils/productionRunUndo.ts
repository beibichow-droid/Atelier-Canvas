import type { CanvasNode, Connection } from '../types';

type UndoEntry = {
    runId: string;
    baselineNodes: Map<string, CanvasNode>;
    baselineConnections: Map<string, Connection>;
    affectedNodeIds: Set<string>;
    affectedConnectionIds: Set<string>;
    latestRevision: number;
    createdAt: number;
    forceConfirmUntil?: number;
};

export type ProductionRunUndoPlan = {
    ok: true;
    nodes: CanvasNode[];
    connections: Connection[];
    restoredNodeIds: string[];
    removedNodeIds: string[];
    restoredConnectionIds: string[];
    removedConnectionIds: string[];
} | {
    ok: false;
    reason: 'missing_snapshot' | 'canvas_changed';
    message: string;
};

const undoEntries = new Map<string, UndoEntry>();
const MAX_UNDO_RUNS = 8;

/** 只读资源根快照：不暴露内部 Map，不消费或清空撤销条目。 */
export function getProductionRunUndoMemoryRoots(): readonly (readonly CanvasNode[])[] {
    return [...undoEntries.values()].map(entry => [...entry.baselineNodes.values()]);
}

function cloneNode(node: CanvasNode): CanvasNode {
    return {
        ...node,
        settings: node.settings ? { ...node.settings } : node.settings,
        previewMjImages: node.previewMjImages ? [...node.previewMjImages] : node.previewMjImages,
        previewMjVideos: node.previewMjVideos ? [...node.previewMjVideos] : node.previewMjVideos,
        frames: node.frames ? node.frames.map((frame) => ({ ...frame })) : node.frames,
    };
}

function cloneConnection(connection: Connection): Connection {
    return {
        ...connection,
        fromGroupNodeIds: connection.fromGroupNodeIds ? [...connection.fromGroupNodeIds] : undefined,
    };
}

function connectionSignature(connection: Connection | undefined): string {
    if (!connection) return '';
    return JSON.stringify({
        id: connection.id,
        from: connection.from,
        to: connection.to,
        inputType: connection.inputType,
        referenceRole: connection.referenceRole,
        fromGroupId: connection.fromGroupId,
        fromGroupNodeIds: connection.fromGroupNodeIds,
    });
}

function trimEntries(): void {
    while (undoEntries.size > MAX_UNDO_RUNS) {
        const first = undoEntries.keys().next().value as string | undefined;
        if (!first) break;
        undoEntries.delete(first);
    }
}

export function captureProductionRunUndoBaseline(
    runId: string,
    nodes: CanvasNode[],
    connections: Connection[],
    revision: number,
    now = Date.now(),
): void {
    if (!runId || undoEntries.has(runId)) return;
    undoEntries.set(runId, {
        runId,
        baselineNodes: new Map(nodes.map((node) => [node.id, cloneNode(node)])),
        baselineConnections: new Map(connections.map((connection) => [connection.id, cloneConnection(connection)])),
        affectedNodeIds: new Set(),
        affectedConnectionIds: new Set(),
        latestRevision: revision,
        createdAt: now,
    });
    trimEntries();
}

export function recordProductionRunCanvasMutation(input: {
    runId: string;
    beforeNodes: CanvasNode[];
    beforeConnections: Connection[];
    afterNodes: CanvasNode[];
    afterConnections: Connection[];
    afterRevision: number;
}): { affectedNodeIds: string[]; affectedConnectionIds: string[] } {
    captureProductionRunUndoBaseline(
        input.runId,
        input.beforeNodes,
        input.beforeConnections,
        input.afterRevision,
    );
    const entry = undoEntries.get(input.runId)!;
    const beforeNodes = new Map(input.beforeNodes.map((node) => [node.id, node]));
    const afterNodes = new Map(input.afterNodes.map((node) => [node.id, node]));
    for (const id of new Set([...beforeNodes.keys(), ...afterNodes.keys()])) {
        if (beforeNodes.get(id) !== afterNodes.get(id)) entry.affectedNodeIds.add(id);
    }
    const beforeConnections = new Map(input.beforeConnections.map((connection) => [connection.id, connection]));
    const afterConnections = new Map(input.afterConnections.map((connection) => [connection.id, connection]));
    for (const id of new Set([...beforeConnections.keys(), ...afterConnections.keys()])) {
        const before = beforeConnections.get(id);
        const after = afterConnections.get(id);
        if (connectionSignature(before) === connectionSignature(after)) continue;
        entry.affectedConnectionIds.add(id);
        if (before) {
            entry.affectedNodeIds.add(before.from);
            entry.affectedNodeIds.add(before.to);
        }
        if (after) {
            entry.affectedNodeIds.add(after.from);
            entry.affectedNodeIds.add(after.to);
        }
    }
    entry.latestRevision = Math.max(entry.latestRevision, input.afterRevision);
    return {
        affectedNodeIds: [...entry.affectedNodeIds],
        affectedConnectionIds: [...entry.affectedConnectionIds],
    };
}

export function hasProductionRunUndo(runId: string): boolean {
    const entry = undoEntries.get(runId);
    return Boolean(entry && (entry.affectedNodeIds.size > 0 || entry.affectedConnectionIds.size > 0));
}

export function prepareProductionRunUndo(input: {
    runId: string;
    currentNodes: CanvasNode[];
    currentConnections: Connection[];
    currentRevision: number;
    expectedRevision?: number;
    now?: number;
}): ProductionRunUndoPlan {
    const entry = undoEntries.get(input.runId);
    if (!entry || (entry.affectedNodeIds.size === 0 && entry.affectedConnectionIds.size === 0)) {
        return { ok: false, reason: 'missing_snapshot', message: '这次生产没有可恢复的画布快照。' };
    }
    const now = input.now ?? Date.now();
    const expected = Number(input.expectedRevision);
    const revisionChanged = Number.isFinite(expected) && input.currentRevision > expected;
    if (revisionChanged && (!entry.forceConfirmUntil || entry.forceConfirmUntil < now)) {
        entry.forceConfirmUntil = now + 8000;
        return {
            ok: false,
            reason: 'canvas_changed',
            message: '生产结束后画布又发生了变化。为防止覆盖新修改，请在 8 秒内再次点击撤销确认。',
        };
    }

    const currentNodeMap = new Map(input.currentNodes.map((node) => [node.id, node]));
    const restoredNodeIds: string[] = [];
    const removedNodeIds: string[] = [];
    for (const nodeId of entry.affectedNodeIds) {
        const baseline = entry.baselineNodes.get(nodeId);
        if (baseline) {
            currentNodeMap.set(nodeId, cloneNode(baseline));
            restoredNodeIds.push(nodeId);
        } else if (currentNodeMap.delete(nodeId)) {
            removedNodeIds.push(nodeId);
        }
    }

    const currentConnectionMap = new Map(input.currentConnections.map((connection) => [connection.id, connection]));
    const restoredConnectionIds: string[] = [];
    const removedConnectionIds: string[] = [];
    for (const connectionId of entry.affectedConnectionIds) {
        const baseline = entry.baselineConnections.get(connectionId);
        if (baseline) {
            currentConnectionMap.set(connectionId, cloneConnection(baseline));
            restoredConnectionIds.push(connectionId);
        } else if (currentConnectionMap.delete(connectionId)) {
            removedConnectionIds.push(connectionId);
        }
    }
    // A created node can have late async connections that were not present when
    // the Agent tool returned. Remove only those incident to nodes being removed.
    for (const [connectionId, connection] of currentConnectionMap) {
        if (removedNodeIds.includes(connection.from) || removedNodeIds.includes(connection.to)) {
            currentConnectionMap.delete(connectionId);
            if (!removedConnectionIds.includes(connectionId)) removedConnectionIds.push(connectionId);
        }
    }
    undoEntries.delete(input.runId);
    return {
        ok: true,
        nodes: [...currentNodeMap.values()],
        connections: [...currentConnectionMap.values()],
        restoredNodeIds,
        removedNodeIds,
        restoredConnectionIds,
        removedConnectionIds,
    };
}

export function clearProductionRunUndoForTests(): void {
    undoEntries.clear();
}
