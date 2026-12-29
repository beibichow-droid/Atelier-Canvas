import type { Dispatch, SetStateAction } from 'react';
import type { CanvasNode, Connection, NodeGroup } from '../../types';
import { coerceCanvasMediaUrl } from '../../utils/image';
import { normalizeRetiredCanvasNode } from '../../utils/retiredCanvasNodes';
import { guardProjectOpenWrite } from './projectOpenWriteGuard';

export const WORKFLOW_APPEND_OFFSET_X = 20;
export const WORKFLOW_APPEND_OFFSET_Y = 20;

export type PreparedWorkflowAppend = {
    nodes: CanvasNode[];
    connections: Connection[];
    groups: NodeGroup[];
};

export type WorkflowAppendCommitPorts = {
    setNodes: Dispatch<SetStateAction<CanvasNode[]>>;
    setConnections: Dispatch<SetStateAction<Connection[]>>;
    setGroups: Dispatch<SetStateAction<NodeGroup[]>>;
};

/** Remap IDs and strip run flags. Host still converts URLs and merges the character library. */
export function prepareWorkflowAppend(data: unknown, generateId: () => string): PreparedWorkflowAppend | null {
    const source = data && typeof data === 'object'
        ? data as { nodes?: unknown; connections?: unknown; groups?: unknown }
        : null;
    if (!source || !Array.isArray(source.nodes)) return null;
    const idMap = new Map<string, string>();
    const nodes = source.nodes.map((node: CanvasNode) => {
        node = normalizeRetiredCanvasNode(node);
        const newId = generateId();
        idMap.set(node.id, newId);
        const cleanedSettings = node.settings ? { ...node.settings } : {};
        if ('_executeTrigger' in cleanedSettings) delete cleanedSettings._executeTrigger;
        const safeContent =
            coerceCanvasMediaUrl((node as { content?: unknown }).content)
            ?? (typeof node.content === 'string' ? node.content : '');
        const cleanedNode: CanvasNode = {
            ...node,
            id: newId,
            content: safeContent,
            x: node.x + WORKFLOW_APPEND_OFFSET_X,
            y: node.y + WORKFLOW_APPEND_OFFSET_Y,
            settings: cleanedSettings,
        };
        if (cleanedNode.type === 'custom-agent') {
            if ('isGenerating' in cleanedNode) delete (cleanedNode as { isGenerating?: unknown }).isGenerating;
            if ('generationProgress' in cleanedNode) delete (cleanedNode as { generationProgress?: unknown }).generationProgress;
        }
        return cleanedNode;
    });
    const connections = (Array.isArray(source.connections) ? source.connections as Connection[] : []).map((conn) => ({
        ...conn,
        id: generateId(),
        from: idMap.get(conn.from) || conn.from,
        to: idMap.get(conn.to) || conn.to,
    }));
    const groups = (Array.isArray(source.groups) ? source.groups as NodeGroup[] : []).map((group) => ({
        ...group,
        id: generateId(),
        nodeIds: group.nodeIds.map((oldId) => idMap.get(oldId) || oldId),
        updatedAt: Date.now(),
    }));
    return { nodes, connections, groups };
}

/** Same-document command: append only. Never replace, clear, or rewrite history/view. */
export function commitWorkflowAppend(
    data: PreparedWorkflowAppend,
    ports: WorkflowAppendCommitPorts,
    isCurrent: () => boolean,
) {
    if (!isCurrent()) return;
    guardProjectOpenWrite(ports.setNodes, isCurrent)((previous) => [...previous, ...data.nodes]);
    guardProjectOpenWrite(ports.setConnections, isCurrent)((previous) => [...previous, ...data.connections]);
    if (data.groups.length > 0) {
        guardProjectOpenWrite(ports.setGroups, isCurrent)((previous) => [...previous, ...data.groups]);
    }
}
