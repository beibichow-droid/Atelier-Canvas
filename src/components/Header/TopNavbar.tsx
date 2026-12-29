/**
 * TopNavbar - 顶部导航栏组件
 * 左侧：画布 / 浏览器切换；右侧：TopNavbarRightActions
 */

import React, { memo, useState, useRef, useEffect, useCallback, useLayoutEffect } from 'react';
import {
    FocusEditModeBanner,
    type FocusEditModeBannerProps,
} from '../Canvas/FocusEditModeBanner';
import { TopNavbarRightActions } from './TopNavbarRightActions';
import type { TopNavbarRightActionsProps } from './topNavbarRightActionsShared';
import type { ProjectMeta } from '../../utils/projectStore';
import { useIsChatOpen } from '../../utils/chatPanelOpenStore';
import { useIsHistoryOpen } from '../../utils/historyPanelOpenStore';
import { useTopNavbarActions } from '../../utils/topNavbarActionsStore';
import { StudioToolSwitch } from '../../app/studioShell/StudioToolSwitch';
import { WorkspaceSwitcher } from '../../app/workspaceBrowser/WorkspaceSwitcher';
import { goWorkspaceCanvas, useWorkspaceSurface } from '../../app/workspaceBrowser/workspaceSurfaceStore';
import { returnStudioOriginFromBrowser, studioBrowserHasReturn } from '../../app/studioShell/studioShellStore';
import { tUi, useUiLanguage } from '../../i18n/uiLanguage';


type RightActionCallbackKeys =
    | 'onOpenSettings'
    | 'onOpenConsole'
    | 'onOpenStorageManage'
    | 'onDownloadSelected'
    | 'onCanvasGridToggle'
    | 'onCanvasGridSpacingChange'
    | 'onCanvasGridDotSizeChange'
    | 'onCanvasSnapToggle'
    | 'onFollowDownstreamOnDragToggle'
    | 'onCanvasMinimapToggle'
    | 'onHideAllInputImagePreviewsToggle'
    | 'onShowAllCanvasConnectionsToggle'
    | 'onConnectionHitWidthChange'
    | 'onAlignmentGuidesToggle'
    | 'onLocateAnimationMaxNodesChange'
    | 'onCanvasBgGlowToggle'
    | 'onNodeDeleteButtonToggle'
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
    | 'onConnectionLineColorChange';

/** Display/state props only. Action callbacks come from topNavbarActionsStore (prop fallback for tests). */
export interface TopNavbarProps
    extends Omit<TopNavbarRightActionsProps, RightActionCallbackKeys>,
        Partial<Pick<TopNavbarRightActionsProps, RightActionCallbackKeys>> {
    projectName: string;
    isEditingProjectName: boolean;
    isSidebarOpen?: boolean;
    /** 侧栏打开时项目名区域的 left 偏移（px）；素材库为 376，其余侧栏为 256 */
    projectNameLeftOffset?: number;
    /** 画布帮助入口：侧栏/浮层打开时为 false */
    showHelpTrigger?: boolean;
    helpPanelExpanded?: boolean;
    onToggleHelpPanel?: () => void;
    onProjectNameChange?: (name: string) => void;
    onEditProjectNameStart?: () => void;
    onEditProjectNameEnd?: () => void;
    projectNameInputRef: React.RefObject<HTMLInputElement>;
    /** 点击新建后显示保存提示（在项目名称下方） */
    showNewProjectSaveHint?: boolean;
    /** 左侧/底部工具栏停靠方式（画布按钮打开列表选择） */
    leftToolbarDock?: 'side' | 'bottom';
    onLeftToolbarDockChange?: (dock: 'side' | 'bottom') => void;
    /** Chat 侧栏嵌入时顶栏右区让位：优先用 DOM/CSS 变量；此 prop 仅作兼容回退 */
    chatSidebarInsetRight?: number;
    /** 焦点编辑：占用水印同一顶栏槽位（菜单内水印不受影响） */
    focusEditBanner?: Omit<FocusEditModeBannerProps, 'zoneLeftPx' | 'zoneRightPx'> | null;
    /** 顶栏项目切换：最近项目列表 */
    projects?: ProjectMeta[];
    currentProjectId?: string | null;
    projectListLoading?: boolean;
    onRefreshProjectList?: () => Promise<ProjectMeta[] | void>;
    onOpenProjectFromSwitcher?: (id: string, projectNameForSync?: string) => void | Promise<void>;
    onCreateNewCanvasFromSwitcher?: () => void;
}

const TopNavbarComponent: React.FC<TopNavbarProps> = ({
    projectName: _projectName,
    isEditingProjectName: _isEditingProjectName,
    isSidebarOpen = false,
    projectNameLeftOffset = 256,
    showHelpTrigger: _showHelpTrigger = false,
    helpPanelExpanded: _helpPanelExpandedProp,
    onToggleHelpPanel: _onToggleHelpPanelProp,
    onProjectNameChange: _onProjectNameChangeProp,
    onEditProjectNameStart: _onEditProjectNameStartProp,
    onEditProjectNameEnd: _onEditProjectNameEndProp,
    projectNameInputRef: _projectNameInputRef,
    showNewProjectSaveHint: _showNewProjectSaveHint = false,
    leftToolbarDock = 'side',
    onLeftToolbarDockChange: onLeftToolbarDockChangeProp,
    chatSidebarInsetRight,
    focusEditBanner = null,
    projects: _projects = [],
    currentProjectId: _currentProjectId = null,
    projectListLoading: _projectListLoading = false,
    onRefreshProjectList: _onRefreshProjectListProp,
    onOpenProjectFromSwitcher: _onOpenProjectFromSwitcherProp,
    onCreateNewCanvasFromSwitcher: _onCreateNewCanvasFromSwitcherProp,
    ...rightActionsProps
}) => {
    useUiLanguage();
    const storedActions = useTopNavbarActions();
    const workspaceSurface = useWorkspaceSurface();
    const onLeftToolbarDockChange = storedActions?.onLeftToolbarDockChange ?? onLeftToolbarDockChangeProp;
    const chatOpen = useIsChatOpen();
    const historyOpen = useIsHistoryOpen();
    const sidebarOpen = isSidebarOpen || historyOpen;
    const [toolbarDockMenuOpen, setToolbarDockMenuOpen] = useState(false);
    const toolbarDockMenuRef = useRef<HTMLDivElement>(null);
    const navbarRef = useRef<HTMLDivElement>(null);
    const switcherRef = useRef<HTMLDivElement>(null);
    const balanceBadgeRef = useRef<HTMLButtonElement>(null);
    const rightActionsRef = useRef<HTMLDivElement>(null);
    const [watermarkZone, setWatermarkZone] = useState<{ left: number; right: number } | null>(null);

    const measureWatermarkZone = useCallback(() => {
        const leftEl = switcherRef.current;
        const rightEl = balanceBadgeRef.current ?? rightActionsRef.current;
        if (!leftEl || !rightEl) return false;

        const left = leftEl.getBoundingClientRect().right;
        const right = rightEl.getBoundingClientRect().left;
        if (right - left < 48) return false;

        setWatermarkZone((prev) =>
            prev?.left === left && prev?.right === right ? prev : { left, right },
        );
        return true;
    }, [workspaceSurface]);

    useLayoutEffect(() => {
        measureWatermarkZone();
        // 打包后首帧偶发 ref/布局未就绪：再补测两帧，避免水印区带一直为 null
        const raf1 = requestAnimationFrame(() => {
            if (!measureWatermarkZone()) {
                requestAnimationFrame(() => {
                    measureWatermarkZone();
                });
            }
        });

        const observed = [
            navbarRef.current,
            switcherRef.current,
            balanceBadgeRef.current,
            rightActionsRef.current,
        ].filter(Boolean) as Element[];

        const ro = new ResizeObserver(() => measureWatermarkZone());
        observed.forEach((el) => ro.observe(el));

        const onResize = () => measureWatermarkZone();
        window.addEventListener('resize', onResize);

        const onTransitionEnd = (e: TransitionEvent) => {
            if (e.propertyName === 'left' || e.propertyName === 'right' || e.propertyName === 'transform') {
                measureWatermarkZone();
            }
        };
        document.addEventListener('transitionend', onTransitionEnd);

        return () => {
            cancelAnimationFrame(raf1);
            ro.disconnect();
            window.removeEventListener('resize', onResize);
            document.removeEventListener('transitionend', onTransitionEnd);
        };
    }, [
        measureWatermarkZone,
        chatSidebarInsetRight,
        isSidebarOpen,
        projectNameLeftOffset,
        workspaceSurface,
    ]);

    useEffect(() => {
        if (!toolbarDockMenuOpen) return;
        const onDoc = (e: MouseEvent) => {
            if (toolbarDockMenuRef.current && !toolbarDockMenuRef.current.contains(e.target as Node)) {
                setToolbarDockMenuOpen(false);
            }
        };
        document.addEventListener('mousedown', onDoc, true);
        return () => document.removeEventListener('mousedown', onDoc, true);
    }, [toolbarDockMenuOpen]);

    const compact = chatOpen || chatSidebarInsetRight != null;

    return (
        <div
            ref={navbarRef}
            data-canvas-top-navbar=""
            className={`absolute top-0 left-0 right-0 h-14 flex items-center justify-between z-[60] pointer-events-none ${rightActionsProps.isDark ? 'shadow-none' : ''}`}
        >
            {/* 左侧：画布 / 浏览器。浏览模式由浏览器层盖住，切回后仍在 */}
            <div
                data-canvas-workspace-switcher=""
                className="absolute pointer-events-auto"
                style={{ left: sidebarOpen ? projectNameLeftOffset : 16 }}
            >
                <div className="relative flex items-center gap-2" ref={toolbarDockMenuRef}>
                    <div ref={switcherRef} className="flex items-center gap-2">
                    <WorkspaceSwitcher
                        isDark={rightActionsProps.isDark}
                        onCanvasClick={() => {
                            if (workspaceSurface !== 'canvas') {
                                if (studioBrowserHasReturn()) returnStudioOriginFromBrowser();
                                else goWorkspaceCanvas();
                                return;
                            }
                            if (!onLeftToolbarDockChange) return;
                            setToolbarDockMenuOpen((open) => !open);
                        }}
                        onCanvasContextMenu={(e) => {
                            if (!onLeftToolbarDockChange) return;
                            e.preventDefault();
                            e.stopPropagation();
                            setToolbarDockMenuOpen(true);
                        }}
                    />
                    <StudioToolSwitch variant="canvas" isDark={rightActionsProps.isDark} />
                    </div>
                    {toolbarDockMenuOpen && onLeftToolbarDockChange && (
                        <div
                            role="menu"
                            className={`absolute top-full left-0 mt-1.5 min-w-[176px] py-1.5 rounded-xl border shadow-none z-[70] ${
                                rightActionsProps.isDark ? 'bg-zinc-900 border-zinc-700' : 'bg-white border-zinc-200'
                            }`}
                        >
                            <div className={`px-3 pb-1 pt-0.5 text-[10px] font-medium ${rightActionsProps.isDark ? 'text-white/35' : 'text-zinc-400'}`}>
                                {tUi("工具栏布局")}</div>
                            <button
                                type="button"
                                role="menuitem"
                                className={`w-full text-left px-3 py-2 text-xs transition-colors ${
                                    leftToolbarDock === 'side'
                                        ? rightActionsProps.isDark
                                            ? 'bg-zinc-800 text-zinc-100'
                                            : 'bg-zinc-100 text-zinc-900'
                                        : rightActionsProps.isDark
                                          ? 'text-zinc-300 hover:bg-zinc-800'
                                          : 'text-zinc-700 hover:bg-zinc-50'
                                }`}
                                onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    onLeftToolbarDockChange('side');
                                    setToolbarDockMenuOpen(false);
                                }}
                            >
                                {tUi("侧边显示")}</button>
                            <button
                                type="button"
                                role="menuitem"
                                className={`w-full text-left px-3 py-2 text-xs transition-colors ${
                                    leftToolbarDock === 'bottom'
                                        ? rightActionsProps.isDark
                                            ? 'bg-zinc-800 text-zinc-100'
                                            : 'bg-zinc-100 text-zinc-900'
                                        : rightActionsProps.isDark
                                          ? 'text-zinc-300 hover:bg-zinc-800'
                                          : 'text-zinc-700 hover:bg-zinc-50'
                                }`}
                                onClick={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                    onLeftToolbarDockChange('bottom');
                                    setToolbarDockMenuOpen(false);
                                }}
                            >
                                {tUi("底部显示")}</button>
                        </div>
                    )}
                </div>
            </div>

            <TopNavbarRightActions
                {...rightActionsProps}
                {...(storedActions
                    ? {
                          onOpenSettings: storedActions.onOpenSettings,
                          onOpenConsole: storedActions.onOpenConsole,
                          onOpenStorageManage: storedActions.onOpenStorageManage,
                          onDownloadSelected: storedActions.onDownloadSelected,
                          onCanvasGridToggle: storedActions.onCanvasGridToggle,
                          onCanvasGridSpacingChange: storedActions.onCanvasGridSpacingChange,
                          onCanvasGridDotSizeChange: storedActions.onCanvasGridDotSizeChange,
                          onCanvasSnapToggle: storedActions.onCanvasSnapToggle,
                          onFollowDownstreamOnDragToggle: storedActions.onFollowDownstreamOnDragToggle,
                          onCanvasMinimapToggle: storedActions.onCanvasMinimapToggle,
                          onShowAllCanvasConnectionsToggle: storedActions.onShowAllCanvasConnectionsToggle,
                          onConnectionHitWidthChange: storedActions.onConnectionHitWidthChange,
                          onHideAllInputImagePreviewsToggle: storedActions.onHideAllInputImagePreviewsToggle,
                          onAlignmentGuidesToggle: storedActions.onAlignmentGuidesToggle,
                          onLocateAnimationMaxNodesChange: storedActions.onLocateAnimationMaxNodesChange,
                          onCanvasBgGlowToggle: storedActions.onCanvasBgGlowToggle,
                          onNodeDeleteButtonToggle: storedActions.onNodeDeleteButtonToggle,
                          onEnableConnectWireTiltToggle: storedActions.onEnableConnectWireTiltToggle,
                          onEnableConnectWireMarqueeToggle: storedActions.onEnableConnectWireMarqueeToggle,
                          onEnableGenerationConnectionFlowToggle: storedActions.onEnableGenerationConnectionFlowToggle,
                          onGenerationConnectionFlowModeChange: storedActions.onGenerationConnectionFlowModeChange,
                          onConnectionFlowSettingsChange: storedActions.onConnectionFlowSettingsChange,
                          onEnableGenerationNodeAnimationToggle: storedActions.onEnableGenerationNodeAnimationToggle,
                          onGenerationNodeAnimationModeChange: storedActions.onGenerationNodeAnimationModeChange,
                          onCanvasGenerationTimerToggle: storedActions.onCanvasGenerationTimerToggle,
                          onConnectionLineStrokeWidthChange: storedActions.onConnectionLineStrokeWidthChange,
                          onConnectionLineOpacityPercentChange: storedActions.onConnectionLineOpacityPercentChange,
                          onConnectionLineColorChange: storedActions.onConnectionLineColorChange,
                      }
                    : {})}
                onOpenSettings={
                    storedActions?.onOpenSettings ?? rightActionsProps.onOpenSettings ?? (() => {})
                }
                compact={compact}
                balanceBadgeRef={balanceBadgeRef}
                rightActionsRef={rightActionsRef}
                className="top-navbar-chat-aware-actions absolute top-1/2 -translate-y-1/2 pointer-events-auto"
                style={
                    chatSidebarInsetRight != null && !chatOpen
                        ? { right: chatSidebarInsetRight + 12 }
                        : undefined
                }
            />

            {focusEditBanner && !chatOpen && workspaceSurface !== 'browser' ? (
                <FocusEditModeBanner
                    {...focusEditBanner}
                    zoneLeftPx={watermarkZone?.left}
                    zoneRightPx={watermarkZone?.right}
                />
            ) : null}
        </div>
    );
};

export const TopNavbar = memo(TopNavbarComponent);

export default TopNavbar;
