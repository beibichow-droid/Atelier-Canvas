import type { CanvasConnectionLayerProps } from '../../components/Canvas/CanvasConnectionLayer';
import type { CanvasConnectionLayerPlanProps } from './toCanvasConnectionLayerPlanProps';

export type CanvasWorldConnectionChrome = Omit<
    CanvasConnectionLayerProps,
    keyof CanvasConnectionLayerPlanProps | 'onSelectConnection' | 'onDeleteConnection'
>;

export type CanvasWorldConnectionCommands = Pick<
    CanvasConnectionLayerProps,
    'onSelectConnection' | 'onDeleteConnection'
>;

/**
 * World connection camera/session chrome. Plan fields stay on
 * toCanvasConnectionLayerPlanProps. Does not flatten the world stack.
 */
export function toCanvasWorldConnectionChrome(params: {
    hideConnections: CanvasWorldConnectionChrome['hideConnections'];
    showAllCanvasConnections: CanvasWorldConnectionChrome['showAllConnections'];
    nodes: CanvasWorldConnectionChrome['nodes'];
    nodesGeometryMap: CanvasWorldConnectionChrome['nodesGeometryMap'];
    groups: CanvasWorldConnectionChrome['groups'];
    effectiveView: CanvasWorldConnectionChrome['view'];
    canvasInnerViewport: { width: number; height: number };
    isDark: CanvasWorldConnectionChrome['isDark'];
    isCanvasPanningActive: CanvasWorldConnectionChrome['isPanning'];
    isDenseGraph: CanvasWorldConnectionChrome['isDenseGraph'];
    selectedNodeId: CanvasWorldConnectionChrome['selectedNodeId'];
    selectedNodeIds: CanvasWorldConnectionChrome['selectedNodeIds'];
    selectedConnectionId: CanvasWorldConnectionChrome['selectedConnectionId'];
    connectionLineStrokeWidth: CanvasWorldConnectionChrome['connectionLineStrokeWidth'];
    connectionLineOpacityPercent: CanvasWorldConnectionChrome['connectionLineOpacityPercent'];
    connectionLineColor?: CanvasWorldConnectionChrome['connectionLineColor'];
    connectionHitWidth?: CanvasWorldConnectionChrome['connectionHitWidth'];
    mergedConnectionEndpoints: CanvasWorldConnectionChrome['collectionEndpoints'];
    intraGroupConnectionIds: CanvasWorldConnectionChrome['intraGroupConnectionIds'];
    enableGenerationConnectionFlow: CanvasWorldConnectionChrome['enableGenerationConnectionFlow'];
    generationConnectionFlowMode: CanvasWorldConnectionChrome['generationConnectionFlowMode'];
    connectionFlowSettings?: CanvasWorldConnectionChrome['connectionFlowSettings'];
    alignmentGuides?: CanvasWorldConnectionChrome['alignmentGuides'];
    connectingSource: CanvasWorldConnectionChrome['connectingSource'];
    connectingTarget: CanvasWorldConnectionChrome['connectingTarget'];
    connectingGroupOutputId: CanvasWorldConnectionChrome['connectingGroupOutputId'];
    multiConnectingSourceIds: CanvasWorldConnectionChrome['multiConnectingSourceIds'];
    multiConnectingTargetIds: CanvasWorldConnectionChrome['multiConnectingTargetIds'];
    svgContainerRef: CanvasWorldConnectionChrome['svgContainerRef'];
    connectingLineRef: CanvasWorldConnectionChrome['connectingLineRef'];
    connectingLineReverseRef: CanvasWorldConnectionChrome['connectingLineReverseRef'];
}): CanvasWorldConnectionChrome {
    return {
        hideConnections: params.hideConnections,
        showAllConnections: params.showAllCanvasConnections,
        nodes: params.nodes,
        nodesGeometryMap: params.nodesGeometryMap,
        groups: params.groups,
        view: params.effectiveView,
        viewportWidth: params.canvasInnerViewport.width,
        viewportHeight: params.canvasInnerViewport.height,
        isDark: params.isDark,
        isPanning: params.isCanvasPanningActive,
        isDenseGraph: params.isDenseGraph,
        selectedNodeId: params.selectedNodeId,
        selectedNodeIds: params.selectedNodeIds,
        selectedConnectionId: params.selectedConnectionId,
        connectionLineStrokeWidth: params.connectionLineStrokeWidth,
        connectionLineOpacityPercent: params.connectionLineOpacityPercent,
        connectionLineColor: params.connectionLineColor,
        connectionHitWidth: params.connectionHitWidth,
        collectionEndpoints: params.mergedConnectionEndpoints,
        intraGroupConnectionIds: params.intraGroupConnectionIds,
        enableGenerationConnectionFlow: params.enableGenerationConnectionFlow,
        generationConnectionFlowMode: params.generationConnectionFlowMode,
        connectionFlowSettings: params.connectionFlowSettings,
        alignmentGuides: params.alignmentGuides,
        connectingSource: params.connectingSource,
        connectingTarget: params.connectingTarget,
        connectingGroupOutputId: params.connectingGroupOutputId,
        multiConnectingSourceIds: params.multiConnectingSourceIds,
        multiConnectingTargetIds: params.multiConnectingTargetIds,
        svgContainerRef: params.svgContainerRef,
        connectingLineRef: params.connectingLineRef,
        connectingLineReverseRef: params.connectingLineReverseRef,
    };
}

export function toCanvasWorldConnectionCommands(params: {
    setSelectedConnectionId: CanvasWorldConnectionCommands['onSelectConnection'];
    handleDeleteConnection: CanvasWorldConnectionCommands['onDeleteConnection'];
}): CanvasWorldConnectionCommands {
    return {
        onSelectConnection: params.setSelectedConnectionId,
        onDeleteConnection: params.handleDeleteConnection,
    };
}
