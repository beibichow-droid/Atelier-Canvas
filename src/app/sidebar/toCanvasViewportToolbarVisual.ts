import type { LeftToolbarProps } from '../../components/Sidebar/LeftToolbar';

export type CanvasViewportToolbarVisual = Pick<
    LeftToolbarProps,
    | 'orientation'
    | 'collapsed'
    | 'isDark'
    | 'activeTool'
    | 'projectPanelOpen'
    | 'poseLibraryOpen'
    | 'projectMemoryOpen'
    | 'textToolActive'
    | 'doodleToolActive'
>;

export type CanvasViewportToolChromeLayout = {
    dock: 'side' | 'bottom';
    leftInsetPx: number;
    collapsed: boolean;
};

/**
 * Viewport left/bottom toolbar display. Dock maps to orientation; text/doodle
 * flags follow activeTool. Action bus stays in leftToolbarActionsStore.
 */
export function toCanvasViewportToolbarVisual(params: {
    leftToolbarDock: 'side' | 'bottom';
    leftToolbarCollapsed: boolean;
    isDark: boolean;
    activeTool: string;
    projectPanelOpen: boolean;
    poseLibraryOpen: boolean;
    projectMemoryOpen: boolean;
}): CanvasViewportToolbarVisual {
    return {
        orientation: params.leftToolbarDock === 'bottom' ? 'horizontal' : 'vertical',
        collapsed: params.leftToolbarCollapsed,
        isDark: params.isDark,
        activeTool: params.activeTool,
        projectPanelOpen: params.projectPanelOpen,
        poseLibraryOpen: params.poseLibraryOpen,
        projectMemoryOpen: params.projectMemoryOpen,
        textToolActive: params.activeTool === 'text-create',
        doodleToolActive: params.activeTool === 'doodle',
    };
}

/**
 * Auto-sync target only when the global studio sidebar toggles between hidden and visible.
 * Manual menu selection ("侧边显示" / "底部显示") updates leftToolbarDock directly and is never overridden.
 */
export function dockForStudioSidebarToggle(studioSidebarHidden: boolean): 'side' | 'bottom' {
    return studioSidebarHidden ? 'side' : 'bottom';
}

/** Floating libraries keep the same dock inset as the canvas viewport bar. */
export function toCanvasViewportToolChromeLayout(params: {
    dock: 'side' | 'bottom';
    aiRoleLibraryOpen: boolean;
    canvasViewportBarLeftPx: number;
    collapsed: boolean;
}): CanvasViewportToolChromeLayout {
    return {
        dock: params.dock,
        leftInsetPx: params.canvasViewportBarLeftPx,
        collapsed: params.collapsed,
    };
}
