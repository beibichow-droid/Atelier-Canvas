import type { CanvasSelectionOverlayLayerProps } from '../../components/Canvas/CanvasSelectionGroupLayer';

export type CanvasSelectionOverlayDocument = Pick<
    CanvasSelectionOverlayLayerProps,
    | 'nodes'
    | 'nodesGeometryMap'
    | 'groups'
    | 'selectedNodeIds'
    | 'isSelecting'
    | 'showBoxSelectBounds'
    | 'showCollectionPopup'
    | 'isDark'
    | 'view'
    | 'batchConnectSourceIds'
    | 'connectingGroupId'
    | 'focusRippleNodeId'
    | 'focusRippleNonce'
    | 'collectedNodeIds'
    | 'isDownloading'
    | 'canDemoSelected'
>;

export type CanvasSelectionOverlayCommands = Pick<
    CanvasSelectionOverlayLayerProps,
    | 'onDragAreaMouseDown'
    | 'onStartBatchConnect'
    | 'onArrangeNodes'
    | 'onExpandCollection'
    | 'updateCollectionPosition'
    | 'onCollectionDragFrame'
    | 'onStartGroupConnect'
    | 'onDownloadSelected'
    | 'onDemoSelected'
>;

/**
 * Overlay document/geometry. showCollectionForBoxSelect → showCollectionPopup.
 * Does not bind overlay onGroupSelect (that stays handleGroupSelect on the
 * existing selection-group bag) and does not leak setSelectedGroupId.
 */
export function toCanvasSelectionOverlayDocument(params: {
    nodes: CanvasSelectionOverlayDocument['nodes'];
    nodesGeometryMap: CanvasSelectionOverlayDocument['nodesGeometryMap'];
    groups: CanvasSelectionOverlayDocument['groups'];
    selectedNodeIds: CanvasSelectionOverlayDocument['selectedNodeIds'];
    isSelecting: CanvasSelectionOverlayDocument['isSelecting'];
    showBoxSelectBounds: CanvasSelectionOverlayDocument['showBoxSelectBounds'];
    showCollectionForBoxSelect: CanvasSelectionOverlayDocument['showCollectionPopup'];
    isDark: CanvasSelectionOverlayDocument['isDark'];
    effectiveView: CanvasSelectionOverlayDocument['view'];
    boxSelectBatchConnectSourceIds: CanvasSelectionOverlayDocument['batchConnectSourceIds'];
    connectingGroupOutputId: CanvasSelectionOverlayDocument['connectingGroupId'];
    focusRippleNodeId: CanvasSelectionOverlayDocument['focusRippleNodeId'];
    focusRippleNonce: CanvasSelectionOverlayDocument['focusRippleNonce'];
    collectedNodeIds: CanvasSelectionOverlayDocument['collectedNodeIds'];
    isDownloading: CanvasSelectionOverlayDocument['isDownloading'];
    canDemoSelected: CanvasSelectionOverlayDocument['canDemoSelected'];
}): CanvasSelectionOverlayDocument {
    return {
        nodes: params.nodes,
        nodesGeometryMap: params.nodesGeometryMap,
        groups: params.groups,
        selectedNodeIds: params.selectedNodeIds,
        isSelecting: params.isSelecting,
        showBoxSelectBounds: params.showBoxSelectBounds,
        showCollectionPopup: params.showCollectionForBoxSelect,
        isDark: params.isDark,
        view: params.effectiveView,
        batchConnectSourceIds: params.boxSelectBatchConnectSourceIds,
        connectingGroupId: params.connectingGroupOutputId,
        focusRippleNodeId: params.focusRippleNodeId,
        focusRippleNonce: params.focusRippleNonce,
        collectedNodeIds: params.collectedNodeIds,
        isDownloading: params.isDownloading,
        canDemoSelected: params.canDemoSelected,
    };
}

/**
 * Overlay collection / box-select / download commands.
 * onGroupSelect / onCreateGroup stay on toSelectionOverlayBindingProps.
 */
export function toCanvasSelectionOverlayCommands(params: {
    startBoxSelectGroupDrag: CanvasSelectionOverlayCommands['onDragAreaMouseDown'];
    handleStartBoxSelectBatchConnect: CanvasSelectionOverlayCommands['onStartBatchConnect'];
    handleArrangeSelected: CanvasSelectionOverlayCommands['onArrangeNodes'];
    expandCollection: CanvasSelectionOverlayCommands['onExpandCollection'];
    updateCollectionPosition: CanvasSelectionOverlayCommands['updateCollectionPosition'];
    handleCollectionDragFrame: CanvasSelectionOverlayCommands['onCollectionDragFrame'];
    handleStartGroupConnect: CanvasSelectionOverlayCommands['onStartGroupConnect'];
    handleDownloadSelected: CanvasSelectionOverlayCommands['onDownloadSelected'];
    handleDemoSelected: CanvasSelectionOverlayCommands['onDemoSelected'];
}): CanvasSelectionOverlayCommands {
    return {
        onDragAreaMouseDown: params.startBoxSelectGroupDrag,
        onStartBatchConnect: params.handleStartBoxSelectBatchConnect,
        onArrangeNodes: params.handleArrangeSelected,
        onExpandCollection: params.expandCollection,
        updateCollectionPosition: params.updateCollectionPosition,
        onCollectionDragFrame: params.handleCollectionDragFrame,
        onStartGroupConnect: params.handleStartGroupConnect,
        onDownloadSelected: params.handleDownloadSelected,
        onDemoSelected: params.handleDemoSelected,
    };
}
