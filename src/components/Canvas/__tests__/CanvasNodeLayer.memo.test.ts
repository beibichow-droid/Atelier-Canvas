import { describe, expect, it } from 'vitest';
import type { CanvasNode } from '../../../types';
import { createCanvasNodeDocumentProjection } from '../../../app/nodeServices/canvasNodeDocumentProjection';
import {
    areCanvasNodeLayerPropsEqual,
    type CanvasNodeLayerProps,
} from '../CanvasNodeLayer';

const node = { id: 'node-1', type: 'gen-image' } as CanvasNode;
const nodeIds = [node.id];
const nodeDocument = createCanvasNodeDocumentProjection();
nodeDocument.publish([node]);
nodeDocument.flush();
const emptyMap = new Map();
const emptySet = new Set<string>();
const viewportStates = new Map([
    [
        node.id,
        {
            isNodeDragging: false,
            boxSelectGroupDragging: false,
            mediaContentInView: true,
            canvasStrictInView: true,
            panPaintKeep: true,
            denseOverviewActive: false,
        },
    ],
]);

const props = (overrides: Partial<CanvasNodeLayerProps> = {}): CanvasNodeLayerProps => ({
    nodeIds,
    nodeDocument,
    defaultEpoch: {},
    downloadAwareEpoch: {},
    nodeDirtyVersionMap: emptyMap,
    selectedNodeId: null,
    selectedNodeIds: emptySet,
    nodeQualityMap: emptyMap,
    visibleNodeIds: emptySet,
    viewportStates,
    connectionDial: null,
    connectionSignatures: emptyMap,
    connectedNodeIds: emptySet,
    duplicateBlockedNodeIds: emptySet,
    groupOutputNodeToGroupId: emptyMap,
    expandedGroupNodeToGroupId: emptyMap,
    previewCollapsedNodeIds: emptySet,
    openDropdownNodeIds: emptySet,
    clipboardPromptReplaceTip: null,
    promptLibraryState: null,
    promptLibraryCollapsedState: false,
    promptLibraryFormState: null,
    rendererRuntimeRef: { current: {} } as CanvasNodeLayerProps['rendererRuntimeRef'],
    ...overrides,
});

describe('CanvasNodeLayer memo boundary', () => {
    it('publishes changed per-source focus analyses to the slots', () => {
        const stable = props();
        expect(areCanvasNodeLayerPropsEqual(stable, { ...stable, focusEditAnalysesByNodeId: { source: [] } })).toBe(false);
    });
    it('keeps the layer stable when all explicit inputs are stable', () => {
        const stable = props();
        expect(areCanvasNodeLayerPropsEqual(stable, { ...stable })).toBe(true);
    });
    it('keeps the layer stable when visibleNodeIds identity is retained', () => {
        const stable = props();
        expect(areCanvasNodeLayerPropsEqual(stable, { ...stable, visibleNodeIds: emptySet })).toBe(true);
        expect(areCanvasNodeLayerPropsEqual(stable, { ...stable, visibleNodeIds: new Set(emptySet) })).toBe(false);
    });

    it('rebuilds the slot list when a scoped source map changes', () => {
        const stable = props();
        expect(
            areCanvasNodeLayerPropsEqual(stable, {
                ...stable,
                viewportStates: new Map(viewportStates),
            }),
        ).toBe(false);
    });
});
