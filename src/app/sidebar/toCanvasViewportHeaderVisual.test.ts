import { expect, it } from 'vitest';
import { toCanvasViewportHeaderVisual } from './toCanvasViewportHeaderVisual';

it('aliases sidebar/grid/project-list owners onto TopNavbar names without leaking actions', () => {
    const projectNameInputRef = { current: null };
    const projects: never[] = [];
    const focusEditBanner = { title: '焦点' };
    const downloadProgress = { current: 1, total: 2 };
    const visual = toCanvasViewportHeaderVisual({
        focusEditBanner: focusEditBanner as never,
        isDark: true,
        projectName: '画布',
        isEditingProjectName: false,
        isDownloading: true,
        downloadProgress,
        canvasSidePanelOpen: true,
        canvasLeftToolbarInsetPx: 360,
        showCanvasHelpPanel: true,
        showCanvasGrid: true,
        effectiveCanvasGridSpacing: 32,
        effectiveCanvasGridDotSize: 2,
        showCanvasSnap: true,
        followDownstreamOnDrag: false,
        showCanvasMinimap: true,
        hideAllInputImagePreviews: true,
        showAllCanvasConnections: false,
        connectionHitWidth: 20,
        showAlignmentGuides: false,
        locateAnimationMaxNodes: 150,
        showCanvasBgGlow: true,
        showNodeDeleteButton: true,
        projectNameInputRef: projectNameInputRef as never,
        showNewProjectSaveHint: true,
        leftToolbarDock: 'bottom',
        enableConnectWireTilt: true,
        enableConnectWireMarquee: false,
        enableGenerationConnectionFlow: true,
        generationConnectionFlowMode: 'default',
        enableGenerationNodeAnimation: false,
        generationNodeAnimationMode: 'off',
        showCanvasGenerationTimer: true,
        connectionLineStrokeWidth: 1.5,
        connectionLineOpacityPercent: 80,
        connectionLineColor: '#3b82f6',
        projects,
        currentProjectId: 'p1',
        projectLoading: true,
    });

    expect(visual.isSidebarOpen).toBe(true);
    expect(visual.projectNameLeftOffset).toBe(360);
    expect(visual.showHelpTrigger).toBe(true);
    expect(visual.canvasGridSpacing).toBe(32);
    expect(visual.canvasGridDotSize).toBe(2);
    expect(visual.projectListLoading).toBe(true);
    expect(visual.projectNameInputRef).toBe(projectNameInputRef);
    expect(visual.focusEditBanner).toBe(focusEditBanner);
    expect(visual.downloadProgress).toBe(downloadProgress);
    expect(visual.projects).toBe(projects);
    expect(visual.leftToolbarDock).toBe('bottom');
    expect(visual.generationNodeAnimationMode).toBe('off');
    expect(visual.generationConnectionFlowMode).toBe('default');
    expect('canvasSidePanelOpen' in visual).toBe(false);
    expect('canvasLeftToolbarInsetPx' in visual).toBe(false);
    expect('showCanvasHelpPanel' in visual).toBe(false);
    expect('effectiveCanvasGridSpacing' in visual).toBe(false);
    expect('projectLoading' in visual).toBe(false);
    expect('onOpenSettings' in visual).toBe(false);
    expect('onClearCanvas' in visual).toBe(false);
    expect('chatSidebarInsetRight' in visual).toBe(false);
});
