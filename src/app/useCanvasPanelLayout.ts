import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import { STORAGE_KEYS } from '../config/nodeDefaults';

import { useLocalStorageBoolean, useLocalStorageString } from '../hooks/useLocalStorage';
import { syncProjectPanelLayoutDom } from '../utils/projectPanelLayoutDom';
import { useLibraryPanelLayoutOccupied } from '../stores/libraryPanelStore';
import { isStudioShellActive, useStudioShellValue } from './studioShell/studioShellStore';
import { dockForStudioSidebarToggle } from './sidebar/toCanvasViewportToolbarVisual';

import {
    loadPoseLibraryPanelState,
    savePoseLibraryPanelState,
} from './appPureHelpers';

type UseCanvasPanelLayoutParams = {
    projectPanelOpen: boolean;
    aiRoleLibraryOpen: boolean;
};

export function useCanvasPanelLayout({
    projectPanelOpen,
    aiRoleLibraryOpen,
}: UseCanvasPanelLayoutParams) {
    const [poseLibraryOpen, setPoseLibraryOpen] = useState(
        () => loadPoseLibraryPanelState(STORAGE_KEYS.POSE_LIBRARY_PANEL).open
    );

    const [leftToolbarCollapsed, setLeftToolbarCollapsed] = useLocalStorageBoolean(STORAGE_KEYS.LEFT_TOOLBAR_COLLAPSED, true);

    const [leftToolbarDockRaw, setLeftToolbarDockRaw] = useLocalStorageString(STORAGE_KEYS.LEFT_TOOLBAR_DOCK, 'side');

    const leftToolbarDock: 'side' | 'bottom' = leftToolbarDockRaw === 'bottom' ? 'bottom' : 'side';

    const setLeftToolbarDock = useCallback((d: 'side' | 'bottom') => {
        setLeftToolbarDockRaw(d);
    }, [setLeftToolbarDockRaw]);

    const studioSidebarHidden = useStudioShellValue('sidebarHidden') ?? false;
    const prevStudioSidebarHiddenRef = useRef(studioSidebarHidden);
    useEffect(() => {
        const previous = prevStudioSidebarHiddenRef.current;
        prevStudioSidebarHiddenRef.current = studioSidebarHidden;
        if (previous === studioSidebarHidden || !isStudioShellActive()) return;
        setLeftToolbarDockRaw(dockForStudioSidebarToggle(studioSidebarHidden));
    }, [studioSidebarHidden, setLeftToolbarDockRaw]);

    useEffect(() => {
        savePoseLibraryPanelState(STORAGE_KEYS.POSE_LIBRARY_PANEL, poseLibraryOpen);
    }, [poseLibraryOpen]);

    const projectPanelWasOpenRef = useRef(false);
    useLayoutEffect(() => {
        if (projectPanelOpen) {
            syncProjectPanelLayoutDom(true);
            projectPanelWasOpenRef.current = true;
            return;
        }
        if (!projectPanelWasOpenRef.current) return;
        projectPanelWasOpenRef.current = false;
        syncProjectPanelLayoutDom(false);
    }, [projectPanelOpen]);

    /** 240px 侧栏 + 16px 间距，与左侧工具栏 `left-[256px]` / CSS `left: 256px` 对齐 */
    const canvasLeftToolbarInsetPx = 256;

    // historyOpen 不入 React 依赖：由 data-history-panel-open + TopNavbar / AppFloatingOverlays 本地订阅处理
    // 素材库与本地素材库为居中浮层，不参与侧栏占位。
    const canvasSidePanelOpen = useLibraryPanelLayoutOccupied(projectPanelOpen);

    const showCanvasHelpPanel =
        !canvasSidePanelOpen &&
        !aiRoleLibraryOpen;

    // 左下角视口条与左侧工具栏共用同一 left，避免侧栏打开后错开 16px
    const canvasViewportBarLeftPx = canvasSidePanelOpen ? canvasLeftToolbarInsetPx : 16;

    return {
        poseLibraryOpen,
        setPoseLibraryOpen,
        leftToolbarCollapsed,
        setLeftToolbarCollapsed,
        leftToolbarDock,
        setLeftToolbarDock,
        canvasLeftToolbarInsetPx,
        canvasSidePanelOpen,
        showCanvasHelpPanel,
        canvasViewportBarLeftPx,
    };
}
