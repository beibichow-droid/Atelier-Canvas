import type { CanvasNode, Connection, ViewState } from '../../types';
import type { CanvasAgentExecuteResult } from '../../services/canvasChatAgent.service';
import {
    findOrphanReferenceNodeIds,
    isOrphanReferenceNode,
} from '../../utils/canvasAgentOrphanCleanup';
import { arrangeNodesFlow, arrangeNodesGrid, arrangeNodesHorizontal, arrangeNodesVertical, hasConnectionsWithin } from '../../utils/canvasAlignment';
import { CANVAS_AGENT_NODE_TITLE_SPACE } from '../../utils/canvasAgentAutoLayout';
import { ELEMENT_X_GAP } from '../../utils/canvasAgentTaskShape';
import type {
    CanvasAgentPayload,
    CommitCanvasConnections,
    CommitCanvasNodes,
} from './canvasAgentActionRuntime';

interface CanvasAgentSelectRuntime {
    resolveNode: (nodeIdOrName: string) => CanvasNode | undefined;
    getCanvasSize: () => { width: number; height: number } | null;
    getView: () => ViewState;
    commitView: (view: ViewState) => void;
    selectNode: (nodeId: string) => void;
}

interface CanvasAgentDeleteRuntime {
    deleteNodes: (nodeIds: string[]) => boolean;
}

interface CanvasAgentCleanupRuntime {
    getNodes: () => CanvasNode[];
    getConnections: () => Connection[];
    commitNodes: CommitCanvasNodes;
    commitConnections: CommitCanvasConnections;
    preserveHistoryBeforeDeletion: (
        deletedNodes: CanvasNode[],
        currentNodes: CanvasNode[],
    ) => void;
    cleanupNodes: (deletedNodes: CanvasNode[], remainingNodes: CanvasNode[]) => void;
}

export function executeCanvasAgentHistory(
    action: 'undo' | 'redo',
    run?: () => boolean,
): CanvasAgentExecuteResult {
    const did = Boolean(run?.());
    if (action === 'undo') {
        return {
            ok: true,
            undone: did,
            noChange: !did,
            hint: did ? '已撤销上一步画布操作' : '没有可撤销的操作',
        };
    }
    return {
        ok: true,
        redone: did,
        noChange: !did,
        hint: did ? '已重做上一步画布操作' : '没有可重做的操作',
    };
}

export function executeCanvasAgentSelectNode(
    payload: CanvasAgentPayload,
    runtime: CanvasAgentSelectRuntime,
): CanvasAgentExecuteResult | null {
    const nodeId = String(payload.nodeId || payload.id || '');
    if (!nodeId) return null;
    runtime.selectNode(nodeId);
    if (payload.focus !== false) {
        const node = runtime.resolveNode(nodeId);
        const canvasSize = runtime.getCanvasSize();
        if (node && canvasSize) {
            const currentView = runtime.getView();
            const currentZoom = currentView.zoom > 0 ? currentView.zoom : 1;
            runtime.commitView({
                zoom: currentZoom,
                x: canvasSize.width / 2 - (node.x + node.width / 2) * currentZoom,
                y: canvasSize.height / 2 - (node.y + node.height / 2) * currentZoom,
            });
        }
    }
    return { ok: true, nodeId };
}

export function executeCanvasAgentDeleteNode(
    payload: CanvasAgentPayload,
    runtime: CanvasAgentDeleteRuntime,
): CanvasAgentExecuteResult {
    const nodeId = String(payload.nodeId || payload.id || '').trim();
    if (!nodeId) return { ok: false, error: 'delete_node requires nodeId' };
    if (!runtime.deleteNodes([nodeId])) {
        return { ok: false, error: `node not found: ${nodeId}` };
    }
    return {
        ok: true,
        nodeId,
        deleted: true,
        hint: `已删除节点 ${nodeId}`,
    };
}

export function executeCanvasAgentCleanupOrphanNodes(
    payload: CanvasAgentPayload,
    runtime: CanvasAgentCleanupRuntime,
): CanvasAgentExecuteResult {
    const currentNodes = runtime.getNodes();
    const currentConnections = runtime.getConnections();
    const keepRaw = payload.keepNodeIds ?? payload.keep;
    const keepNodeIds = Array.isArray(keepRaw)
        ? keepRaw.map((id) => String(id).trim()).filter(Boolean)
        : [];
    const explicitRaw = payload.nodeIds;
    const explicitTargets = Array.isArray(explicitRaw)
        ? explicitRaw.map((id) => String(id).trim()).filter(Boolean)
        : [];
    const keepSet = new Set(keepNodeIds);
    const verifiedExplicit = explicitTargets.filter((id) => {
        if (keepSet.has(id)) return false;
        const node = currentNodes.find((candidate) => candidate.id === id);
        return Boolean(node && isOrphanReferenceNode(node, currentConnections));
    });
    const targets = explicitTargets.length > 0
        ? verifiedExplicit
        : findOrphanReferenceNodeIds(currentNodes, currentConnections, { keepNodeIds });
    if (explicitTargets.length > 0 && verifiedExplicit.length !== explicitTargets.length) {
        const dropped = explicitTargets.length - verifiedExplicit.length;
        return {
            ok: false,
            error: `cleanup_orphan_nodes: ${dropped} 个显式 nodeIds 不是孤立参考图，已拒绝整单删除`,
            hint: '仅允许删除无连线的 input-image / preview 参考图；请先 get_canvas_state 核对 nodeId',
        };
    }

    const targetSet = new Set(targets);
    const nextNodes = currentNodes.filter((node) => !targetSet.has(node.id));
    const nodesToDelete = currentNodes.filter((node) => targetSet.has(node.id));
    if (nodesToDelete.length > 0) {
        runtime.preserveHistoryBeforeDeletion(nodesToDelete, currentNodes);
        runtime.cleanupNodes(nodesToDelete, nextNodes);
    }
    runtime.commitNodes((previous) => previous.filter((node) => !targetSet.has(node.id)));
    runtime.commitConnections((previous) => previous.filter(
        (connection) => !targetSet.has(connection.from) && !targetSet.has(connection.to),
    ));
    return {
        ok: true,
        deletedNodeIds: targets,
        noChange: targets.length === 0,
        hint: targets.length > 0
            ? `已清理 ${targets.length} 个孤立参考图`
            : '画布无孤立参考图（isOrphanRef）',
    };
}

/** Tidies the given nodes from their current top-left corner; only x/y change. */
export function executeCanvasAgentArrangeNodes(
    payload: CanvasAgentPayload,
    runtime: { getNodes: () => CanvasNode[]; commitNodes: CommitCanvasNodes; getConnections?: () => Connection[] },
): CanvasAgentExecuteResult {
    const requested = Array.isArray(payload.nodeIds) ? payload.nodeIds.map((id) => String(id).trim()).filter(Boolean) : [];
    const present = runtime.getNodes().filter((node) => requested.includes(node.id));
    if (present.length < 2) return { ok: false, error: 'arrange_nodes: 至少需要 2 个画布上存在的节点' };
    const ids = new Set(present.map((node) => node.id));
    const connections = runtime.getConnections?.() ?? [];
    // Connected nodes default to the wiring order: upstream left, downstream right.
    const mode = String(payload.mode || (hasConnectionsWithin(ids, connections) ? 'flow' : 'grid'));
    const gap = typeof payload.gap === 'number' && payload.gap >= 0 ? Math.min(400, payload.gap) : ELEMENT_X_GAP;
    // Titles sit above each card, so rows need extra room or a title lands on the card above it.
    const rowGap = gap + CANVAS_AGENT_NODE_TITLE_SPACE;
    const columns = typeof payload.columns === 'number' && payload.columns > 0 ? payload.columns : undefined;
    const x = typeof payload.x === 'number' ? payload.x : Math.min(...present.map((node) => node.x));
    const y = typeof payload.y === 'number' ? payload.y : Math.min(...present.map((node) => node.y));
    const anchor = { x, y, centerX: x + Math.max(...present.map((node) => node.width)) / 2 };
    runtime.commitNodes((previous) => mode === 'flow' ? arrangeNodesFlow(previous, ids, connections, anchor, gap, rowGap)
        : mode === 'horizontal' ? arrangeNodesHorizontal(previous, ids, anchor, gap)
        : mode === 'vertical' ? arrangeNodesVertical(previous, ids, anchor, rowGap)
            : arrangeNodesGrid(previous, ids, anchor, gap, columns, rowGap, requested));
    return { ok: true, affectedNodeIds: [...ids], hint: `已整理 ${ids.size} 个节点（${mode}）` };
}
