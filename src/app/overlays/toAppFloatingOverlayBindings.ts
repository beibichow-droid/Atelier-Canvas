import type { AppFloatingOverlaysProps } from '../AppFloatingOverlays';
import type { CanvasNode, Connection, NodeGroup, ViewState } from '../../types';

export type AppFloatingLightbox = Pick<
    AppFloatingOverlaysProps,
    | 'enrichedLightboxItem'
    | 'onLightboxClose'
    | 'onLightboxNavigate'
    | 'onSendToCanvas'
    | 'isCanvasFullscreen'
    | 'canvasContainerRef'
    | 'lightboxOpen'
>;

export type AppFloatingMinimap = Pick<
    AppFloatingOverlaysProps,
    | 'showCanvasMinimap'
    | 'onCanvasMinimapToggle'
    | 'canvasMinimapView'
    | 'canvasMinimapViewportWidth'
    | 'canvasMinimapViewportHeight'
    | 'canvasMinimapConnections'
    | 'canvasMinimapGroups'
    | 'onCanvasMinimapViewChange'
    | 'onCanvasMinimapViewDragStart'
    | 'onCanvasMinimapViewDragEnd'
    | 'onCanvasMinimapNodeFocus'
    | 'onCanvasMinimapGroupFocus'
>;

export type AppFloatingViewportChrome = Pick<
    AppFloatingOverlaysProps,
    | 'hideCanvasViewportBar'
    | 'isDark'
    | 'theme'
    | 'setTheme'
    | 'canvasViewportBarLeftPx'
    | 'view'
    | 'setView'
    | 'onViewportZoomChange'
    | 'isZoomLocked'
    | 'setIsZoomLocked'
    | 'canvasBgColorDark'
    | 'canvasBgColorLight'
    | 'setCanvasBgColorDark'
    | 'setCanvasBgColorLight'
    | 'showCanvasHelpPanel'
    | 'leftToolbarDock'
    | 'handleAlign'
    | 'alignPanelOpen'
    | 'setAlignPanelOpen'
    | 'materialLibraryOpen'
    | 'onToggleMaterialLibrary'
    | 'hideConnections'
    | 'onToggleConnections'
    | 'canvasSuspendedForOverlay'
    | 'currentProjectId'
    | 'projectName'
    | 'currentChatId'
>;

export type AppFloatingOverlaySession = Pick<
    AppFloatingOverlaysProps,
    | 'nodes'
    | 'selectedNodeIds'
    | 'visibleNodesCount'
    | 'nodeQualityMap'
    | 'framePressure'
    | 'dragNodeId'
    | 'resizingNodeId'
    | 'connectingSource'
    | 'connectingTarget'
    | 'isDragging'
    | 'isPanning'
    | 'history'
>;

/** Lightbox stays a viewport overlay; not a world-stack child. */
export function toAppFloatingLightbox(params: {
    enrichedLightboxItem: AppFloatingLightbox['enrichedLightboxItem'];
    handleLightboxClose: AppFloatingLightbox['onLightboxClose'];
    handleFloatingLightboxNavigate: AppFloatingLightbox['onLightboxNavigate'];
    handleSendToCanvas: AppFloatingLightbox['onSendToCanvas'];
    isCanvasFullscreen: AppFloatingLightbox['isCanvasFullscreen'];
    canvasContainerRef: AppFloatingLightbox['canvasContainerRef'];
    lightboxOpen: AppFloatingLightbox['lightboxOpen'];
}): AppFloatingLightbox {
    return {
        enrichedLightboxItem: params.enrichedLightboxItem,
        onLightboxClose: params.handleLightboxClose,
        onLightboxNavigate: params.handleFloatingLightboxNavigate,
        onSendToCanvas: params.handleSendToCanvas,
        isCanvasFullscreen: params.isCanvasFullscreen,
        canvasContainerRef: params.canvasContainerRef,
        lightboxOpen: params.lightboxOpen,
    };
}

/**
 * Navigation minimap camera uses effectiveView, not React view.
 * Connections are dependency wires only (no agent_sequence).
 */
export function toAppFloatingMinimap(params: {
    showCanvasMinimap: AppFloatingMinimap['showCanvasMinimap'];
    handleCanvasMinimapToggle: AppFloatingMinimap['onCanvasMinimapToggle'];
    effectiveView: ViewState;
    viewportSize: { width: number; height: number };
    canvasDependencyConnections: Connection[];
    groups: NodeGroup[];
    handleMinimapViewChange: AppFloatingMinimap['onCanvasMinimapViewChange'];
    handleMinimapViewDragStart: AppFloatingMinimap['onCanvasMinimapViewDragStart'];
    handleMinimapViewDragEnd: AppFloatingMinimap['onCanvasMinimapViewDragEnd'];
    centerViewToNode: AppFloatingMinimap['onCanvasMinimapNodeFocus'];
    centerViewToGroup: AppFloatingMinimap['onCanvasMinimapGroupFocus'];
}): AppFloatingMinimap {
    return {
        showCanvasMinimap: params.showCanvasMinimap,
        onCanvasMinimapToggle: params.handleCanvasMinimapToggle,
        canvasMinimapView: params.effectiveView,
        canvasMinimapViewportWidth: params.viewportSize.width,
        canvasMinimapViewportHeight: params.viewportSize.height,
        canvasMinimapConnections: params.canvasDependencyConnections,
        canvasMinimapGroups: params.groups,
        onCanvasMinimapViewChange: params.handleMinimapViewChange,
        onCanvasMinimapViewDragStart: params.handleMinimapViewDragStart,
        onCanvasMinimapViewDragEnd: params.handleMinimapViewDragEnd,
        onCanvasMinimapNodeFocus: params.centerViewToNode,
        onCanvasMinimapGroupFocus: params.centerViewToGroup,
    };
}

/**
 * Viewport bar / help / align chrome.
 * Hide the bar for split-image modals; camera for zoom is React view, not effectiveView.
 */
export function toAppFloatingViewportChrome(params: {
    freeSplitModalOpen: boolean;
    gridSplitModalOpen: boolean;
    isDark: AppFloatingViewportChrome['isDark'];
    theme: AppFloatingViewportChrome['theme'];
    setTheme: AppFloatingViewportChrome['setTheme'];
    canvasViewportBarLeftPx: AppFloatingViewportChrome['canvasViewportBarLeftPx'];
    view: AppFloatingViewportChrome['view'];
    setView: AppFloatingViewportChrome['setView'];
    handleViewportBarZoomChange: AppFloatingViewportChrome['onViewportZoomChange'];
    isZoomLocked: AppFloatingViewportChrome['isZoomLocked'];
    setIsZoomLocked: AppFloatingViewportChrome['setIsZoomLocked'];
    canvasBgColorDark: AppFloatingViewportChrome['canvasBgColorDark'];
    canvasBgColorLight: AppFloatingViewportChrome['canvasBgColorLight'];
    setCanvasBgColorDark: AppFloatingViewportChrome['setCanvasBgColorDark'];
    setCanvasBgColorLight: AppFloatingViewportChrome['setCanvasBgColorLight'];
    showCanvasHelpPanel: AppFloatingViewportChrome['showCanvasHelpPanel'];
    leftToolbarDock: AppFloatingViewportChrome['leftToolbarDock'];
    handleAlign: AppFloatingViewportChrome['handleAlign'];
    alignPanelOpen: AppFloatingViewportChrome['alignPanelOpen'];
    setAlignPanelOpen: AppFloatingViewportChrome['setAlignPanelOpen'];
    materialLibraryOpen: AppFloatingViewportChrome['materialLibraryOpen'];
    handleToggleMaterialLibraryFromOverlay: AppFloatingViewportChrome['onToggleMaterialLibrary'];
    hideConnections: AppFloatingViewportChrome['hideConnections'];
    handleToggleConnections: AppFloatingViewportChrome['onToggleConnections'];
    canvasSuspendedForOverlay: AppFloatingViewportChrome['canvasSuspendedForOverlay'];
    currentProjectId: AppFloatingViewportChrome['currentProjectId'];
    currentProjectName: string | null | undefined;
    projectName: string;
    currentChatId: AppFloatingViewportChrome['currentChatId'];
}): AppFloatingViewportChrome {
    return {
        hideCanvasViewportBar: params.freeSplitModalOpen || params.gridSplitModalOpen,
        isDark: params.isDark,
        theme: params.theme,
        setTheme: params.setTheme,
        canvasViewportBarLeftPx: params.canvasViewportBarLeftPx,
        view: params.view,
        setView: params.setView,
        onViewportZoomChange: params.handleViewportBarZoomChange,
        isZoomLocked: params.isZoomLocked,
        setIsZoomLocked: params.setIsZoomLocked,
        canvasBgColorDark: params.canvasBgColorDark,
        canvasBgColorLight: params.canvasBgColorLight,
        setCanvasBgColorDark: params.setCanvasBgColorDark,
        setCanvasBgColorLight: params.setCanvasBgColorLight,
        showCanvasHelpPanel: params.showCanvasHelpPanel,
        leftToolbarDock: params.leftToolbarDock,
        handleAlign: params.handleAlign,
        alignPanelOpen: params.alignPanelOpen,
        setAlignPanelOpen: params.setAlignPanelOpen,
        materialLibraryOpen: params.materialLibraryOpen,
        onToggleMaterialLibrary: params.handleToggleMaterialLibraryFromOverlay,
        hideConnections: params.hideConnections,
        onToggleConnections: params.handleToggleConnections,
        canvasSuspendedForOverlay: params.canvasSuspendedForOverlay,
        currentProjectId: params.currentProjectId,
        projectName: params.currentProjectName || params.projectName,
        currentChatId: params.currentChatId,
    };
}

/** Perf/debug session. Pan is React isPanning, not isCanvasPanningActive. */
export function toAppFloatingOverlaySession(params: {
    nodes: CanvasNode[];
    selectedNodeIds: AppFloatingOverlaySession['selectedNodeIds'];
    visibleNodes: readonly unknown[];
    nodeQualityMap: AppFloatingOverlaySession['nodeQualityMap'];
    framePressure: AppFloatingOverlaySession['framePressure'];
    dragNodeId: AppFloatingOverlaySession['dragNodeId'];
    resizingNodeId: AppFloatingOverlaySession['resizingNodeId'];
    connectingSource: AppFloatingOverlaySession['connectingSource'];
    connectingTarget: AppFloatingOverlaySession['connectingTarget'];
    isDragging: AppFloatingOverlaySession['isDragging'];
    isPanning: AppFloatingOverlaySession['isPanning'];
    history: AppFloatingOverlaySession['history'];
}): AppFloatingOverlaySession {
    return {
        nodes: params.nodes,
        selectedNodeIds: params.selectedNodeIds,
        visibleNodesCount: params.visibleNodes.length,
        nodeQualityMap: params.nodeQualityMap,
        framePressure: params.framePressure,
        dragNodeId: params.dragNodeId,
        resizingNodeId: params.resizingNodeId,
        connectingSource: params.connectingSource,
        connectingTarget: params.connectingTarget,
        isDragging: params.isDragging,
        isPanning: params.isPanning,
        history: params.history,
    };
}
