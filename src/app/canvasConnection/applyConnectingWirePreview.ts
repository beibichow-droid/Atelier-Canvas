import type { CanvasNode, NodeGroup } from '../../types';
import { getGroupOutputConnectAnchor, resolveGroupIdForMultiConnect } from '../../utils/groupHelpers';
import { getMultiConnectingLineElement } from './multiConnectingLineCache';

export type ConnectingWirePreviewNode = Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>;

export type ConnectingWirePreviewWrite = (
    groupEl: SVGGElement | null,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
) => void;

/**
 * Direct-DOM live wire preview. Returns whether this frame should record the
 * pointer as lastConnectingClientPos (same branches as the canvas mousemove path).
 */
export function applyConnectingWirePreview(params: {
    sourceId?: string | null;
    targetId?: string | null;
    multiSourceIds?: string[] | null;
    multiTargetIds?: string[] | null;
    worldX: number;
    worldY: number;
    getNode: (id: string) => ConnectingWirePreviewNode | undefined;
    groups: NodeGroup[];
    nodes: CanvasNode[];
    connectingLine: SVGGElement | null;
    connectingLineReverse: SVGGElement | null;
    updateConnectingLineDOM: ConnectingWirePreviewWrite;
}): boolean {
    const {
        sourceId,
        targetId,
        multiSourceIds,
        multiTargetIds,
        worldX,
        worldY,
        getNode,
        groups,
        nodes,
        connectingLine,
        connectingLineReverse,
        updateConnectingLineDOM,
    } = params;

    if (sourceId) {
        const fromNode = getNode(sourceId);
        if (!fromNode || !connectingLine) return false;
        updateConnectingLineDOM(
            connectingLine,
            fromNode.x + fromNode.width,
            fromNode.y + fromNode.height / 2,
            worldX,
            worldY,
        );
        return true;
    }

    if (targetId) {
        const toNode = getNode(targetId);
        if (!toNode || !connectingLineReverse) return false;
        updateConnectingLineDOM(
            connectingLineReverse,
            toNode.x,
            toNode.y + toNode.height / 2,
            worldX,
            worldY,
        );
        return true;
    }

    if (multiSourceIds && multiSourceIds.length > 0) {
        const groupConnectId = resolveGroupIdForMultiConnect(multiSourceIds, groups, nodes);
        if (groupConnectId && connectingLine) {
            const group = groups.find((candidate) => candidate.id === groupConnectId);
            if (!group) return false;
            const anchor = getGroupOutputConnectAnchor(group, nodes);
            updateConnectingLineDOM(connectingLine, anchor.x, anchor.y, worldX, worldY);
            return true;
        }
        for (const sourceNodeId of multiSourceIds) {
            const fromNode = getNode(sourceNodeId);
            if (!fromNode) continue;
            const groupEl = getMultiConnectingLineElement(sourceNodeId, multiSourceIds, multiTargetIds);
            if (!groupEl) continue;
            updateConnectingLineDOM(
                groupEl,
                fromNode.x + fromNode.width,
                fromNode.y + fromNode.height / 2,
                worldX,
                worldY,
            );
        }
        return true;
    }

    if (multiTargetIds && multiTargetIds.length > 0) {
        for (const targetNodeId of multiTargetIds) {
            const toNode = getNode(targetNodeId);
            if (!toNode) continue;
            const groupEl = getMultiConnectingLineElement(targetNodeId, multiSourceIds, multiTargetIds);
            if (!groupEl) continue;
            updateConnectingLineDOM(
                groupEl,
                toNode.x,
                toNode.y + toNode.height / 2,
                worldX,
                worldY,
            );
        }
        return true;
    }

    return false;
}
