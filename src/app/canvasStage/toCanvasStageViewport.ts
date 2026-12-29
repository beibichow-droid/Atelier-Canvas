import type { Ref } from 'react';
import type { CanvasStageProps } from '../../components/Canvas/CanvasStage';
import type { CanvasReferencePickBannerProps } from '../../components/Canvas/CanvasReferencePickBanner';
import type { CanvasBatchConnectionDialSelection } from '../../components/Canvas/CanvasBatchConnectionDials';
import type { ViewState } from '../../types';
import type { TextToolStore } from '../textTool/textToolStore';
import type { ProjectMeta } from '../../utils/projectStore';

export type CanvasStageShell = Pick<
    CanvasStageProps,
    | 'suspended'
    | 'interactionBlocked'
    | 'containerRef'
    | 'canvasRef'
    | 'canvasWorldRef'
    | 'isDark'
    | 'isPanning'
    | 'backgroundColor'
    | 'showBgGlow'
>;

/**
 * Viewport surface shell. Stage pan is React isPanning, not isCanvasPanningActive.
 * Split/director overlays block hits; they do not enter canvas-world.
 */
export function toCanvasStageShell(params: {
    canvasSuspendedForOverlay: boolean;
    freeSplitModalOpen: boolean;
    gridSplitModalOpen: boolean;
    canvasContainerRef: Ref<HTMLDivElement>;
    canvasRef: Ref<HTMLDivElement>;
    canvasWorldRef: Ref<HTMLDivElement>;
    isDark: boolean;
    isPanning: boolean;
    canvasBgColorDark: string;
    canvasBgColorLight: string;
    showCanvasBgGlow?: boolean;
}): CanvasStageShell {
    return {
        suspended: params.canvasSuspendedForOverlay,
        interactionBlocked:
            params.canvasSuspendedForOverlay || params.freeSplitModalOpen || params.gridSplitModalOpen,
        containerRef: params.canvasContainerRef,
        canvasRef: params.canvasRef,
        canvasWorldRef: params.canvasWorldRef,
        isDark: params.isDark,
        isPanning: params.isPanning,
        backgroundColor: params.isDark ? params.canvasBgColorDark : params.canvasBgColorLight,
        showBgGlow: params.showCanvasBgGlow === true,
    };
}

/** World-grid uses camera `view`, not effectiveView (frozen-viewport). */
export function toCanvasStageGrid(params: {
    showCanvasGrid: boolean;
    isDark: boolean;
    view: ViewState;
    effectiveCanvasGridSpacing: number;
    effectiveCanvasGridDotSize: number;
}): CanvasStageProps['grid'] {
    return {
        showGrid: params.showCanvasGrid,
        isDark: params.isDark,
        zoom: params.view.zoom,
        viewX: params.view.x,
        viewY: params.view.y,
        gridSpacing: params.effectiveCanvasGridSpacing,
        gridDotSize: params.effectiveCanvasGridDotSize,
    };
}

export function isCanvasEmptyStateVisible(nodeCount: number, emptyStateDismissed: boolean): boolean {
    return nodeCount === 0 && !emptyStateDismissed;
}

export function toCanvasProjectBarProps(params: {
    isDark: boolean;
    projects: ProjectMeta[];
    projectLoading: boolean;
    refreshProjectList: () => Promise<ProjectMeta[] | void>;
    handleOpenProjectFromSwitcher: (id: string, projectNameForSync?: string) => void | Promise<void | boolean>;
    handleCreateNewCanvasFromSwitcher: () => void;
}): {
    isDark: boolean;
    projects: ProjectMeta[];
    isLoading: boolean;
    onRefreshList: () => Promise<ProjectMeta[]>;
    onOpenProject: (id: string, projectNameForSync?: string) => Promise<void>;
    onCreateNew: () => void;
} {
    return {
        isDark: params.isDark,
        projects: params.projects,
        isLoading: params.projectLoading,
        onRefreshList: params.refreshProjectList as () => Promise<ProjectMeta[]>,
        onOpenProject: params.handleOpenProjectFromSwitcher as (
            id: string,
            projectNameForSync?: string,
        ) => Promise<void>,
        onCreateNew: params.handleCreateNewCanvasFromSwitcher,
    };
}

/** Compact-ref banner only. Storyboard / focus-edit picks stay off this pill. */
export function toCanvasReferencePickBannerProps(params: {
    compactRefCanvasPickTargetGenNodeId: string | null;
    dismissCompactRefCanvasPick: CanvasReferencePickBannerProps['onCancel'];
    selectedCount?: number;
}): CanvasReferencePickBannerProps {
    return {
        active: Boolean(params.compactRefCanvasPickTargetGenNodeId),
        onCancel: params.dismissCompactRefCanvasPick,
        selectedCount: params.selectedCount,
    };
}

export function toCanvasTextDraftOverlayProps(params: {
    store: TextToolStore;
    effectiveView: ViewState;
    isDark: boolean;
}): { store: TextToolStore; view: ViewState; isDark: boolean } {
    return {
        store: params.store,
        view: params.effectiveView,
        isDark: params.isDark,
    };
}

export function toCanvasBatchConnectionDialsProps(params: {
    multiImageSelection: CanvasBatchConnectionDialSelection;
    reverseBatchSelection: CanvasBatchConnectionDialSelection;
    effectiveView: ViewState;
    isDark: boolean;
    handleStartMultiConnection: (sourceNodeIds: string[]) => void;
    handleStartReverseBatchConnection: (targetNodeIds: string[]) => void;
}): {
    multiImageSelection: CanvasBatchConnectionDialSelection;
    reverseBatchSelection: CanvasBatchConnectionDialSelection;
    viewZoom: number;
    viewOffset: { x: number; y: number };
    isDark: boolean;
    onStartMultiConnection: (sourceNodeIds: string[]) => void;
    onStartReverseBatchConnection: (targetNodeIds: string[]) => void;
} {
    return {
        multiImageSelection: params.multiImageSelection,
        reverseBatchSelection: params.reverseBatchSelection,
        viewZoom: params.effectiveView.zoom,
        viewOffset: { x: params.effectiveView.x, y: params.effectiveView.y },
        isDark: params.isDark,
        onStartMultiConnection: params.handleStartMultiConnection,
        onStartReverseBatchConnection: params.handleStartReverseBatchConnection,
    };
}
