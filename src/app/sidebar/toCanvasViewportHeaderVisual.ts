import type { TopNavbarProps } from '../../components/Header/TopNavbar';

export type CanvasViewportHeaderVisual = Pick<
    TopNavbarProps,
    | 'focusEditBanner'
    | 'isDark'
    | 'projectName'
    | 'isEditingProjectName'
    | 'isDownloading'
    | 'downloadProgress'
    | 'isSidebarOpen'
    | 'projectNameLeftOffset'
    | 'showHelpTrigger'
    | 'showCanvasGrid'
    | 'canvasGridSpacing'
    | 'canvasGridDotSize'
    | 'showCanvasSnap'
    | 'followDownstreamOnDrag'
    | 'showCanvasMinimap'
    | 'hideAllInputImagePreviews'
    | 'showAllCanvasConnections'
    | 'connectionHitWidth'
    | 'showAlignmentGuides'
    | 'locateAnimationMaxNodes'
    | 'showCanvasBgGlow'
    | 'showNodeDeleteButton'
    | 'projectNameInputRef'
    | 'showNewProjectSaveHint'
    | 'leftToolbarDock'
    | 'enableConnectWireTilt'
    | 'enableConnectWireMarquee'
    | 'enableGenerationConnectionFlow'
    | 'generationConnectionFlowMode'
    | 'connectionFlowSettings'
    | 'enableGenerationNodeAnimation'
    | 'generationNodeAnimationMode'
    | 'showCanvasGenerationTimer'
    | 'connectionLineStrokeWidth'
    | 'connectionLineOpacityPercent'
    | 'connectionLineColor'
    | 'projects'
    | 'currentProjectId'
    | 'projectListLoading'
>;

/**
 * Viewport header display. Aliases App owner names onto TopNavbar.
 * Action bus stays in topNavbarActionsStore — this bag has no on* handlers.
 */
export function toCanvasViewportHeaderVisual(params: {
    focusEditBanner: CanvasViewportHeaderVisual['focusEditBanner'];
    isDark: CanvasViewportHeaderVisual['isDark'];
    projectName: CanvasViewportHeaderVisual['projectName'];
    isEditingProjectName: CanvasViewportHeaderVisual['isEditingProjectName'];
    isDownloading: CanvasViewportHeaderVisual['isDownloading'];
    downloadProgress: CanvasViewportHeaderVisual['downloadProgress'];
    canvasSidePanelOpen: CanvasViewportHeaderVisual['isSidebarOpen'];
    canvasLeftToolbarInsetPx: CanvasViewportHeaderVisual['projectNameLeftOffset'];
    showCanvasHelpPanel: CanvasViewportHeaderVisual['showHelpTrigger'];
    showCanvasGrid: CanvasViewportHeaderVisual['showCanvasGrid'];
    effectiveCanvasGridSpacing: CanvasViewportHeaderVisual['canvasGridSpacing'];
    effectiveCanvasGridDotSize: CanvasViewportHeaderVisual['canvasGridDotSize'];
    showCanvasSnap: CanvasViewportHeaderVisual['showCanvasSnap'];
    followDownstreamOnDrag: CanvasViewportHeaderVisual['followDownstreamOnDrag'];
    showCanvasMinimap: CanvasViewportHeaderVisual['showCanvasMinimap'];
    hideAllInputImagePreviews: CanvasViewportHeaderVisual['hideAllInputImagePreviews'];
    showAllCanvasConnections: CanvasViewportHeaderVisual['showAllCanvasConnections'];
    connectionHitWidth: CanvasViewportHeaderVisual['connectionHitWidth'];
    showAlignmentGuides: CanvasViewportHeaderVisual['showAlignmentGuides'];
    locateAnimationMaxNodes: CanvasViewportHeaderVisual['locateAnimationMaxNodes'];
    showCanvasBgGlow: CanvasViewportHeaderVisual['showCanvasBgGlow'];
    showNodeDeleteButton: CanvasViewportHeaderVisual['showNodeDeleteButton'];
    projectNameInputRef: CanvasViewportHeaderVisual['projectNameInputRef'];
    showNewProjectSaveHint: CanvasViewportHeaderVisual['showNewProjectSaveHint'];
    leftToolbarDock: CanvasViewportHeaderVisual['leftToolbarDock'];
    enableConnectWireTilt: CanvasViewportHeaderVisual['enableConnectWireTilt'];
    enableConnectWireMarquee: CanvasViewportHeaderVisual['enableConnectWireMarquee'];
    enableGenerationConnectionFlow: CanvasViewportHeaderVisual['enableGenerationConnectionFlow'];
    generationConnectionFlowMode: CanvasViewportHeaderVisual['generationConnectionFlowMode'];
    connectionFlowSettings?: CanvasViewportHeaderVisual['connectionFlowSettings'];
    enableGenerationNodeAnimation: CanvasViewportHeaderVisual['enableGenerationNodeAnimation'];
    generationNodeAnimationMode: CanvasViewportHeaderVisual['generationNodeAnimationMode'];
    showCanvasGenerationTimer: CanvasViewportHeaderVisual['showCanvasGenerationTimer'];
    connectionLineStrokeWidth: CanvasViewportHeaderVisual['connectionLineStrokeWidth'];
    connectionLineOpacityPercent: CanvasViewportHeaderVisual['connectionLineOpacityPercent'];
    connectionLineColor: CanvasViewportHeaderVisual['connectionLineColor'];
    projects: CanvasViewportHeaderVisual['projects'];
    currentProjectId: CanvasViewportHeaderVisual['currentProjectId'];
    projectLoading: CanvasViewportHeaderVisual['projectListLoading'];
}): CanvasViewportHeaderVisual {
    return {
        focusEditBanner: params.focusEditBanner,
        isDark: params.isDark,
        projectName: params.projectName,
        isEditingProjectName: params.isEditingProjectName,
        isDownloading: params.isDownloading,
        downloadProgress: params.downloadProgress,
        isSidebarOpen: params.canvasSidePanelOpen,
        projectNameLeftOffset: params.canvasLeftToolbarInsetPx,
        showHelpTrigger: params.showCanvasHelpPanel,
        showCanvasGrid: params.showCanvasGrid,
        canvasGridSpacing: params.effectiveCanvasGridSpacing,
        canvasGridDotSize: params.effectiveCanvasGridDotSize,
        showCanvasSnap: params.showCanvasSnap,
        followDownstreamOnDrag: params.followDownstreamOnDrag,
        showCanvasMinimap: params.showCanvasMinimap,
        hideAllInputImagePreviews: params.hideAllInputImagePreviews,
        showAllCanvasConnections: params.showAllCanvasConnections,
        connectionHitWidth: params.connectionHitWidth,
        showAlignmentGuides: params.showAlignmentGuides,
        locateAnimationMaxNodes: params.locateAnimationMaxNodes,
        showCanvasBgGlow: params.showCanvasBgGlow,
        showNodeDeleteButton: params.showNodeDeleteButton,
        projectNameInputRef: params.projectNameInputRef,
        showNewProjectSaveHint: params.showNewProjectSaveHint,
        leftToolbarDock: params.leftToolbarDock,
        enableConnectWireTilt: params.enableConnectWireTilt,
        enableConnectWireMarquee: params.enableConnectWireMarquee,
        enableGenerationConnectionFlow: params.enableGenerationConnectionFlow,
        generationConnectionFlowMode: params.generationConnectionFlowMode,
        connectionFlowSettings: params.connectionFlowSettings,
        enableGenerationNodeAnimation: params.enableGenerationNodeAnimation,
        generationNodeAnimationMode: params.generationNodeAnimationMode,
        showCanvasGenerationTimer: params.showCanvasGenerationTimer,
        connectionLineStrokeWidth: params.connectionLineStrokeWidth,
        connectionLineOpacityPercent: params.connectionLineOpacityPercent,
        connectionLineColor: params.connectionLineColor,
        projects: params.projects,
        currentProjectId: params.currentProjectId,
        projectListLoading: params.projectLoading,
    };
}
