import { expect, it } from 'vitest';
import {
    toCanvasNodeLayerGraphIndex,
    toCanvasNodeRendererGraphIndex,
} from './toCanvasNodeRendererGraphIndex';

it('aliases collapse and director-dropdown ids onto runtime names without leaking callbacks', () => {
    const connectionSignatures = new Map([['n1', 'sig']]);
    const generationHistoryByNodeId = new Map([['n1', []]]);
    const connectedNodeIds = new Set(['n1']);
    const duplicateBlockedNodeIds = new Set(['n2']);
    const groupOutputNodeToGroupId = new Map([['out', 'g1']]);
    const expandedGroupNodeToGroupId = new Map([['n3', 'g1']]);
    const previewCollapsedOrCompactNodeIds = new Set(['n3']);
    const genInlineDirectorUiNodeIds = new Set(['n4']);
    const graph = toCanvasNodeRendererGraphIndex({
        connectionSignatures,
        generationHistoryByNodeId,
        connectedNodeIds,
        duplicateBlockedNodeIds,
        groupOutputNodeToGroupId,
        expandedGroupNodeToGroupId,
        previewCollapsedOrCompactNodeIds,
        genInlineDirectorUiNodeIds,
    });

    expect(graph.connectionSignatures).toBe(connectionSignatures);
    expect(graph.generationHistoryByNodeId).toBe(generationHistoryByNodeId);
    expect(graph.connectedNodeIds).toBe(connectedNodeIds);
    expect(graph.duplicateBlockedNodeIds).toBe(duplicateBlockedNodeIds);
    expect(graph.groupOutputNodeToGroupId).toBe(groupOutputNodeToGroupId);
    expect(graph.expandedGroupNodeToGroupId).toBe(expandedGroupNodeToGroupId);
    expect(graph.previewCollapsedNodeIds).toBe(previewCollapsedOrCompactNodeIds);
    expect(graph.openDropdownNodeIds).toBe(genInlineDirectorUiNodeIds);
    expect(Object.keys(graph).sort()).toEqual([
        'connectedNodeIds',
        'connectionSignatures',
        'duplicateBlockedNodeIds',
        'expandedGroupNodeToGroupId',
        'generationHistoryByNodeId',
        'groupOutputNodeToGroupId',
        'openDropdownNodeIds',
        'previewCollapsedNodeIds',
    ]);
    expect('getNodeCallbacks' in graph).toBe(false);
    expect('nodeDirtyVersionMap' in graph).toBe(false);
    expect('previewCollapsedOrCompactNodeIds' in graph).toBe(false);
    expect('genInlineDirectorUiNodeIds' in graph).toBe(false);

    const layer = toCanvasNodeLayerGraphIndex(graph);
    expect(layer.previewCollapsedNodeIds).toBe(previewCollapsedOrCompactNodeIds);
    expect(layer.openDropdownNodeIds).toBe(genInlineDirectorUiNodeIds);
    expect(layer.connectionSignatures).toBe(connectionSignatures);
    expect('generationHistoryByNodeId' in layer).toBe(false);
});
