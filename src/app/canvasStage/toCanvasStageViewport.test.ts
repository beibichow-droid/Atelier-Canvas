import { expect, it, vi } from 'vitest';
import {
    isCanvasEmptyStateVisible,
    toCanvasBatchConnectionDialsProps,
    toCanvasProjectBarProps,
    toCanvasReferencePickBannerProps,
    toCanvasStageGrid,
    toCanvasStageShell,
    toCanvasTextDraftOverlayProps,
} from './toCanvasStageViewport';

it('blocks stage hits for overlay/split and keeps React isPanning off the canvas-panning-active flag', () => {
    const canvasContainerRef = { current: null };
    const canvasRef = { current: null };
    const canvasWorldRef = { current: null };
    const shell = toCanvasStageShell({
        canvasSuspendedForOverlay: true,
        freeSplitModalOpen: false,
        gridSplitModalOpen: true,
        canvasContainerRef,
        canvasRef,
        canvasWorldRef,
        isDark: true,
        isPanning: false,
        canvasBgColorDark: '#09090b',
        canvasBgColorLight: '#f4f4f5',
    });
    expect(shell.suspended).toBe(true);
    expect(shell.interactionBlocked).toBe(true);
    expect(shell.isPanning).toBe(false);
    expect(shell.backgroundColor).toBe('#09090b');
    expect(shell.showBgGlow).toBe(false);
    expect(shell.containerRef).toBe(canvasContainerRef);
    expect('isCanvasPanningActive' in shell).toBe(false);
    expect('worldChildren' in shell).toBe(false);
    expect('visualState' in shell).toBe(false);

    const lit = toCanvasStageShell({
        canvasSuspendedForOverlay: false,
        freeSplitModalOpen: false,
        gridSplitModalOpen: false,
        canvasContainerRef,
        canvasRef,
        canvasWorldRef,
        isDark: false,
        isPanning: true,
        canvasBgColorDark: '#09090b',
        canvasBgColorLight: '#f4f4f5',
        showCanvasBgGlow: true,
    });
    expect(lit.interactionBlocked).toBe(false);
    expect(lit.isPanning).toBe(true);
    expect(lit.backgroundColor).toBe('#f4f4f5');
    expect(lit.showBgGlow).toBe(true);
});

it('maps the camera view onto the world grid, not effectiveView', () => {
    const view = { x: 10, y: 20, zoom: 1.5 };
    const grid = toCanvasStageGrid({
        showCanvasGrid: true,
        isDark: true,
        view,
        effectiveCanvasGridSpacing: 32,
        effectiveCanvasGridDotSize: 2,
    });
    expect(grid.showGrid).toBe(true);
    expect(grid.zoom).toBe(1.5);
    expect(grid.viewX).toBe(10);
    expect(grid.viewY).toBe(20);
    expect(grid.gridSpacing).toBe(32);
    expect('effectiveView' in grid).toBe(false);
    expect('showCanvasGrid' in grid).toBe(false);
});

it('shows empty state only on a blank undismissed canvas', () => {
    expect(isCanvasEmptyStateVisible(0, false)).toBe(true);
    expect(isCanvasEmptyStateVisible(0, true)).toBe(false);
    expect(isCanvasEmptyStateVisible(1, false)).toBe(false);
});

it('aliases project-switcher owners onto the empty-canvas project bar', () => {
    const projects: never[] = [];
    const refreshProjectList = vi.fn();
    const handleOpenProjectFromSwitcher = vi.fn();
    const handleCreateNewCanvasFromSwitcher = vi.fn();
    const bar = toCanvasProjectBarProps({
        isDark: true,
        projects,
        projectLoading: true,
        refreshProjectList,
        handleOpenProjectFromSwitcher,
        handleCreateNewCanvasFromSwitcher,
    });
    expect(bar.isLoading).toBe(true);
    expect(bar.projects).toBe(projects);
    expect(bar.onRefreshList).toBe(refreshProjectList);
    expect(bar.onOpenProject).toBe(handleOpenProjectFromSwitcher);
    expect(bar.onCreateNew).toBe(handleCreateNewCanvasFromSwitcher);
    expect('projectLoading' in bar).toBe(false);
});

it('activates the compact-ref banner only, not storyboard or focus-edit', () => {
    const dismissCompactRefCanvasPick = vi.fn();
    const active = toCanvasReferencePickBannerProps({
        compactRefCanvasPickTargetGenNodeId: 'gen-1',
        dismissCompactRefCanvasPick,
    });
    expect(active.active).toBe(true);
    expect(active.onCancel).toBe(dismissCompactRefCanvasPick);
    expect(toCanvasReferencePickBannerProps({
        compactRefCanvasPickTargetGenNodeId: null,
        dismissCompactRefCanvasPick,
    }).active).toBe(false);
    expect('storyboardShotCanvasPick' in active).toBe(false);
    expect('focusEditTargetGenNodeId' in active).toBe(false);
});

it('aliases effectiveView onto the viewport text-draft and batch-dial slots', () => {
    const store = { subscribe: vi.fn() };
    const effectiveView = { x: 5, y: 6, zoom: 2 };
    const draft = toCanvasTextDraftOverlayProps({
        store: store as never,
        effectiveView,
        isDark: true,
    });
    expect(draft.view).toBe(effectiveView);
    expect(draft.store).toBe(store);
    expect('effectiveView' in draft).toBe(false);

    const handleStartMultiConnection = vi.fn();
    const handleStartReverseBatchConnection = vi.fn();
    const multiImageSelection = { nodeIds: ['a'], dialPosition: { x: 1, y: 2 } };
    const dials = toCanvasBatchConnectionDialsProps({
        multiImageSelection,
        reverseBatchSelection: null,
        effectiveView,
        isDark: false,
        handleStartMultiConnection,
        handleStartReverseBatchConnection,
    });
    expect(dials.viewZoom).toBe(2);
    expect(dials.viewOffset).toEqual({ x: 5, y: 6 });
    expect(dials.multiImageSelection).toBe(multiImageSelection);
    expect(dials.onStartMultiConnection).toBe(handleStartMultiConnection);
    expect(dials.onStartReverseBatchConnection).toBe(handleStartReverseBatchConnection);
    expect('canvasWorldRef' in dials).toBe(false);
});
