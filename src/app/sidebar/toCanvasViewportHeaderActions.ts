import type { TopNavbarActions } from '../../utils/topNavbarActionsStore';

export type CanvasViewportHeaderProjectActions = Pick<
    TopNavbarActions,
    | 'onProjectNameChange'
    | 'onEditProjectNameStart'
    | 'onEditProjectNameEnd'
    | 'onLeftToolbarDockChange'
    | 'onRefreshProjectList'
    | 'onOpenProjectFromSwitcher'
    | 'onCreateNewCanvasFromSwitcher'
    | 'onOpenSettings'
    | 'onOpenConsole'
    | 'onOpenStorageManage'
    | 'onDownloadSelected'
>;

export type CanvasViewportHeaderDisplayActions = Pick<
    TopNavbarActions,
    | 'onCanvasGridToggle'
    | 'onCanvasGridSpacingChange'
    | 'onCanvasGridDotSizeChange'
    | 'onCanvasSnapToggle'
    | 'onFollowDownstreamOnDragToggle'
    | 'onCanvasMinimapToggle'
    | 'onCanvasMinimapDockChange'
    | 'onShowAllCanvasConnectionsToggle'
    | 'onConnectionHitWidthChange'
    | 'onHideAllInputImagePreviewsToggle'
    | 'onAlignmentGuidesToggle'
    | 'onLocateAnimationMaxNodesChange'
    | 'onCanvasBgGlowToggle'
    | 'onNodeDeleteButtonToggle'
>;

export type CanvasViewportHeaderWireActions = Pick<
    TopNavbarActions,
    | 'onEnableConnectWireTiltToggle'
    | 'onEnableConnectWireMarqueeToggle'
    | 'onEnableGenerationConnectionFlowToggle'
    | 'onGenerationConnectionFlowModeChange'
    | 'onConnectionFlowSettingsChange'
    | 'onEnableGenerationNodeAnimationToggle'
    | 'onGenerationNodeAnimationModeChange'
    | 'onCanvasGenerationTimerToggle'
    | 'onConnectionLineStrokeWidthChange'
    | 'onConnectionLineOpacityPercentChange'
    | 'onConnectionLineColorChange'
>;

/** Project chrome on the viewport header. Not world generate. */
export function toCanvasViewportHeaderProjectActions(params: {
    setProjectName: CanvasViewportHeaderProjectActions['onProjectNameChange'];
    handleEditProjectNameStart: CanvasViewportHeaderProjectActions['onEditProjectNameStart'];
    finishEditingProjectName: CanvasViewportHeaderProjectActions['onEditProjectNameEnd'];
    setLeftToolbarDock: CanvasViewportHeaderProjectActions['onLeftToolbarDockChange'];
    refreshProjectList: CanvasViewportHeaderProjectActions['onRefreshProjectList'];
    handleOpenProjectFromSwitcher: CanvasViewportHeaderProjectActions['onOpenProjectFromSwitcher'];
    handleCreateNewCanvasFromSwitcher: CanvasViewportHeaderProjectActions['onCreateNewCanvasFromSwitcher'];
    openSettingsPanel: CanvasViewportHeaderProjectActions['onOpenSettings'];
    toggleConsolePanel: CanvasViewportHeaderProjectActions['onOpenConsole'];
    openStorageManagePanel: CanvasViewportHeaderProjectActions['onOpenStorageManage'];
    handleDownloadSelected: CanvasViewportHeaderProjectActions['onDownloadSelected'];
}): CanvasViewportHeaderProjectActions {
    return {
        onProjectNameChange: params.setProjectName,
        onEditProjectNameStart: params.handleEditProjectNameStart,
        onEditProjectNameEnd: params.finishEditingProjectName,
        onLeftToolbarDockChange: params.setLeftToolbarDock,
        onRefreshProjectList: params.refreshProjectList,
        onOpenProjectFromSwitcher: params.handleOpenProjectFromSwitcher,
        onCreateNewCanvasFromSwitcher: params.handleCreateNewCanvasFromSwitcher,
        onOpenSettings: params.openSettingsPanel,
        onOpenConsole: params.toggleConsolePanel,
        onOpenStorageManage: params.openStorageManagePanel,
        onDownloadSelected: params.handleDownloadSelected,
    };
}

/**
 * Header display-pref toggles. Minimap dock was never wired in App;
 * keep the no-op rather than inventing a second minimap store.
 */
export function toCanvasViewportHeaderDisplayActions(params: {
    handleCanvasGridToggle: CanvasViewportHeaderDisplayActions['onCanvasGridToggle'];
    setCanvasGridSpacing: CanvasViewportHeaderDisplayActions['onCanvasGridSpacingChange'];
    setCanvasGridDotSize: CanvasViewportHeaderDisplayActions['onCanvasGridDotSizeChange'];
    handleCanvasSnapToggle: CanvasViewportHeaderDisplayActions['onCanvasSnapToggle'];
    handleFollowDownstreamOnDragToggle: CanvasViewportHeaderDisplayActions['onFollowDownstreamOnDragToggle'];
    handleCanvasMinimapToggle: CanvasViewportHeaderDisplayActions['onCanvasMinimapToggle'];
    handleShowAllCanvasConnectionsToggle: CanvasViewportHeaderDisplayActions['onShowAllCanvasConnectionsToggle'];
    setConnectionHitWidth: CanvasViewportHeaderDisplayActions['onConnectionHitWidthChange'];
    handleHideAllInputImagePreviewsToggle: CanvasViewportHeaderDisplayActions['onHideAllInputImagePreviewsToggle'];
    handleAlignmentGuidesToggle: CanvasViewportHeaderDisplayActions['onAlignmentGuidesToggle'];
    setLocateAnimationMaxNodes: CanvasViewportHeaderDisplayActions['onLocateAnimationMaxNodesChange'];
    handleCanvasBgGlowToggle: CanvasViewportHeaderDisplayActions['onCanvasBgGlowToggle'];
    handleNodeDeleteButtonToggle: CanvasViewportHeaderDisplayActions['onNodeDeleteButtonToggle'];
}): CanvasViewportHeaderDisplayActions {
    return {
        onCanvasGridToggle: params.handleCanvasGridToggle,
        onCanvasGridSpacingChange: params.setCanvasGridSpacing,
        onCanvasGridDotSizeChange: params.setCanvasGridDotSize,
        onCanvasSnapToggle: params.handleCanvasSnapToggle,
        onFollowDownstreamOnDragToggle: params.handleFollowDownstreamOnDragToggle,
        onCanvasMinimapToggle: params.handleCanvasMinimapToggle,
        onCanvasMinimapDockChange: () => {},
        onShowAllCanvasConnectionsToggle: params.handleShowAllCanvasConnectionsToggle,
        onConnectionHitWidthChange: params.setConnectionHitWidth,
        onHideAllInputImagePreviewsToggle: params.handleHideAllInputImagePreviewsToggle,
        onAlignmentGuidesToggle: params.handleAlignmentGuidesToggle,
        onLocateAnimationMaxNodesChange: params.setLocateAnimationMaxNodes,
        onCanvasBgGlowToggle: params.handleCanvasBgGlowToggle,
        onNodeDeleteButtonToggle: params.handleNodeDeleteButtonToggle,
    };
}

/** Connect-wire / generation chrome on the header. Not node generate(). */
export function toCanvasViewportHeaderWireActions(params: {
    handleEnableConnectWireTiltToggle: CanvasViewportHeaderWireActions['onEnableConnectWireTiltToggle'];
    handleEnableConnectWireMarqueeToggle: CanvasViewportHeaderWireActions['onEnableConnectWireMarqueeToggle'];
    handleEnableGenerationConnectionFlowToggle: CanvasViewportHeaderWireActions['onEnableGenerationConnectionFlowToggle'];
    handleGenerationConnectionFlowModeChange: CanvasViewportHeaderWireActions['onGenerationConnectionFlowModeChange'];
    setConnectionFlowSettings?: CanvasViewportHeaderWireActions['onConnectionFlowSettingsChange'];
    handleEnableGenerationNodeAnimationToggle: CanvasViewportHeaderWireActions['onEnableGenerationNodeAnimationToggle'];
    handleGenerationNodeAnimationModeChange: CanvasViewportHeaderWireActions['onGenerationNodeAnimationModeChange'];
    handleCanvasGenerationTimerToggle: CanvasViewportHeaderWireActions['onCanvasGenerationTimerToggle'];
    setConnectionLineStrokeWidthRaw: CanvasViewportHeaderWireActions['onConnectionLineStrokeWidthChange'];
    setConnectionLineOpacityPercentRaw: CanvasViewportHeaderWireActions['onConnectionLineOpacityPercentChange'];
    onConnectionLineColorChange: CanvasViewportHeaderWireActions['onConnectionLineColorChange'];
}): CanvasViewportHeaderWireActions {
    return {
        onEnableConnectWireTiltToggle: params.handleEnableConnectWireTiltToggle,
        onEnableConnectWireMarqueeToggle: params.handleEnableConnectWireMarqueeToggle,
        onEnableGenerationConnectionFlowToggle: params.handleEnableGenerationConnectionFlowToggle,
        onGenerationConnectionFlowModeChange: params.handleGenerationConnectionFlowModeChange,
        onConnectionFlowSettingsChange: params.setConnectionFlowSettings,
        onEnableGenerationNodeAnimationToggle: params.handleEnableGenerationNodeAnimationToggle,
        onGenerationNodeAnimationModeChange: params.handleGenerationNodeAnimationModeChange,
        onCanvasGenerationTimerToggle: params.handleCanvasGenerationTimerToggle,
        onConnectionLineStrokeWidthChange: params.setConnectionLineStrokeWidthRaw,
        onConnectionLineOpacityPercentChange: params.setConnectionLineOpacityPercentRaw,
        onConnectionLineColorChange: params.onConnectionLineColorChange,
    };
}
