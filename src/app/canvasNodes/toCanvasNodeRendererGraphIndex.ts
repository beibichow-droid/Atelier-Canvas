import type { CanvasNodeRendererRuntime } from '../../components/Canvas/canvasNodeRuntime';

export type CanvasNodeRendererGraphIndex = Pick<
    CanvasNodeRendererRuntime,
    | 'connectionSignatures'
    | 'generationHistoryByNodeId'
    | 'connectedNodeIds'
    | 'duplicateBlockedNodeIds'
    | 'groupOutputNodeToGroupId'
    | 'expandedGroupNodeToGroupId'
    | 'previewCollapsedNodeIds'
    | 'openDropdownNodeIds'
>;

/** Layer slot: same graph index without per-node history (history stays runtime-only). */
export type CanvasNodeLayerGraphIndex = Omit<CanvasNodeRendererGraphIndex, 'generationHistoryByNodeId'>;

/**
 * Node-shell graph index. Aliases group-visibility collapse and inline-director
 * dropdown ids onto runtime/layer names. Callbacks and dirty versions stay out.
 */
export function toCanvasNodeRendererGraphIndex(params: {
    connectionSignatures: CanvasNodeRendererGraphIndex['connectionSignatures'];
    generationHistoryByNodeId: CanvasNodeRendererGraphIndex['generationHistoryByNodeId'];
    connectedNodeIds: CanvasNodeRendererGraphIndex['connectedNodeIds'];
    duplicateBlockedNodeIds: CanvasNodeRendererGraphIndex['duplicateBlockedNodeIds'];
    groupOutputNodeToGroupId: CanvasNodeRendererGraphIndex['groupOutputNodeToGroupId'];
    expandedGroupNodeToGroupId: CanvasNodeRendererGraphIndex['expandedGroupNodeToGroupId'];
    previewCollapsedOrCompactNodeIds: CanvasNodeRendererGraphIndex['previewCollapsedNodeIds'];
    genInlineDirectorUiNodeIds: CanvasNodeRendererGraphIndex['openDropdownNodeIds'];
}): CanvasNodeRendererGraphIndex {
    return {
        connectionSignatures: params.connectionSignatures,
        generationHistoryByNodeId: params.generationHistoryByNodeId,
        connectedNodeIds: params.connectedNodeIds,
        duplicateBlockedNodeIds: params.duplicateBlockedNodeIds,
        groupOutputNodeToGroupId: params.groupOutputNodeToGroupId,
        expandedGroupNodeToGroupId: params.expandedGroupNodeToGroupId,
        previewCollapsedNodeIds: params.previewCollapsedOrCompactNodeIds,
        openDropdownNodeIds: params.genInlineDirectorUiNodeIds,
    };
}

export function toCanvasNodeLayerGraphIndex(
    graph: CanvasNodeRendererGraphIndex,
): CanvasNodeLayerGraphIndex {
    const { generationHistoryByNodeId: _history, ...layer } = graph;
    return layer;
}
