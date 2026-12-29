import type { CanvasNode, Connection } from '../../types';
import { findAgentNodeIdByName } from '../../utils/canvasAgentNodeIdResolve';

export type CanvasAgentPayload = Record<string, unknown>;
export type CanvasAgentAction = {
    requestId?: string;
    action: string;
    payload?: CanvasAgentPayload;
};
export type CanvasAgentActionOptions = { deferFlush?: boolean; assertCurrent?: () => void; requireGenerationReceipt?: boolean; preserveGenerationSettings?: boolean };
export type CommitCanvasNodes = (
    updater: (previous: CanvasNode[]) => CanvasNode[],
) => CanvasNode[];
export type CommitCanvasConnections = (
    updater: (previous: Connection[]) => Connection[],
) => Connection[];

export interface CanvasAgentMutationRuntime {
    getNodes: () => CanvasNode[];
    getConnections: () => Connection[];
    commitNodes: CommitCanvasNodes;
    commitConnections: CommitCanvasConnections;
    resolveNode: (nodeIdOrName: string) => CanvasNode | undefined;
    generateId: () => string;
}

export function resolveCanvasAgentNode(
    nodeIdOrName: string,
    nodes: readonly CanvasNode[],
): CanvasNode | undefined {
    const key = String(nodeIdOrName || '').trim();
    if (!key) return undefined;
    const byId = nodes.find((node) => node.id === key);
    if (byId) return byId;
    const resolvedId = findAgentNodeIdByName(
        key,
        nodes.map((node) => ({
            id: node.id,
            type: node.type,
            nodeName: node.nodeName,
        })),
        'any',
    );
    return resolvedId ? nodes.find((node) => node.id === resolvedId) : undefined;
}
