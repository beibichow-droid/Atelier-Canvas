/**
 * TopNavbar 动作注册表。
 *
 * 目的：TopNavbar 是 memo 组件，但 App 一直传内联箭头函数，每次 App 重渲染
 * 回调引用都变 → 浅比较恒失败 → 顶栏被无关状态（chat 输入、画布拖拽等）反复拖着重渲染。
 *
 * 方案（不是逐个 useCallback 打补丁，而是结构性下沉）：
 * - App 首帧通过 registerTopNavbarActions 注册一个「永久稳定的转发壳」；
 * - 之后 App 每次 render 只把最新实现写进 latestRef.current（ref 赋值，零渲染成本，
 *   且不通知订阅者，不会引发任何重渲染）；
 * - TopNavbar 通过 useTopNavbarActions 拿到稳定壳，调用时转发到最新实现。
 *
 * 注意：本 store 只供 TopNavbar 这一轻量子树订阅，勿在 App 根用 useSyncExternalStore。
 */
import { useSyncExternalStore } from 'react';
import type { ProjectMeta } from './projectStore';
import type { GenerationNodeAnimationMode } from './generationNodeAnimationMode';
import type { GenerationConnectionFlowMode } from './generationConnectionFlowMode';
import type { ConnectionFlowSettings } from './connectionFlowAppearance';

export interface TopNavbarActions {
    onToggleHelpPanel?: () => void;
    onProjectNameChange: (name: string) => void;
    onEditProjectNameStart: () => void;
    onEditProjectNameEnd: () => void;
    onLeftToolbarDockChange: (dock: 'side' | 'bottom') => void;
    onRefreshProjectList: () => Promise<ProjectMeta[] | void>;
    onOpenProjectFromSwitcher: (id: string, nameForSync?: string) => void | Promise<void | boolean>;
    onCreateNewCanvasFromSwitcher: () => void;
    onOpenSettings: () => void;
    onOpenConsole: () => void;
    onOpenStorageManage: () => void;
    onDownloadSelected: () => void;
    onCanvasGridToggle: () => void;
    onCanvasGridSpacingChange: (value: number) => void;
    onCanvasGridDotSizeChange: (value: number) => void;
    onCanvasSnapToggle: () => void;
    onFollowDownstreamOnDragToggle: () => void;
    onCanvasMinimapToggle: () => void;
    onCanvasMinimapDockChange: (dock: 'left' | 'right') => void;
    onShowAllCanvasConnectionsToggle: () => void;
    onConnectionHitWidthChange: (value: number) => void;
    onHideAllInputImagePreviewsToggle: () => void;
    onAlignmentGuidesToggle: () => void;
    onLocateAnimationMaxNodesChange: (value: number) => void;
    onCanvasBgGlowToggle: () => void;
    onNodeDeleteButtonToggle: () => void;
    onEnableConnectWireTiltToggle: () => void;
    onEnableConnectWireMarqueeToggle: () => void;
    onEnableGenerationConnectionFlowToggle: () => void;
    onGenerationConnectionFlowModeChange: (mode: GenerationConnectionFlowMode) => void;
    onConnectionFlowSettingsChange?: (settings: ConnectionFlowSettings) => void;
    onEnableGenerationNodeAnimationToggle: () => void;
    onGenerationNodeAnimationModeChange: (mode: GenerationNodeAnimationMode) => void;
    onCanvasGenerationTimerToggle: () => void;
    onConnectionLineStrokeWidthChange: (value: number) => void;
    onConnectionLineOpacityPercentChange: (value: number) => void;
    onConnectionLineColorChange: (value: string) => void;
}

let registered: TopNavbarActions | null = null;
const listeners = new Set<() => void>();

function emit(): void {
    listeners.forEach((l) => l());
}

export function registerTopNavbarActions(actions: TopNavbarActions): TopNavbarActions {
    registered = actions;
    emit();
    return actions;
}

export function getTopNavbarActions(): TopNavbarActions | null {
    return registered;
}

export function subscribeTopNavbarActions(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** 仅 TopNavbar 等轻量子树订阅；引用稳定（注册一次后不变），不会引起多余重渲染 */
export function useTopNavbarActions(): TopNavbarActions | null {
    return useSyncExternalStore(subscribeTopNavbarActions, getTopNavbarActions, getTopNavbarActions);
}

/**
 * 创建永久稳定的转发壳：所有方法转发到 latestRef.current（App 每次 render 更新的最新实现）。
 * 壳对象只创建一次，引用永远不变，memo 浅比较可通过。
 */
export function createTopNavbarActionsForwarder(
    latestRef: { current: TopNavbarActions | null },
): TopNavbarActions {
    const fwd = (key: keyof TopNavbarActions) =>
        (...args: unknown[]): unknown => {
            const impl = latestRef.current?.[key] as unknown as
                | ((...a: unknown[]) => unknown)
                | undefined;
            return impl?.(...args);
        };
    return {
        onToggleHelpPanel: fwd('onToggleHelpPanel'),
        onProjectNameChange: fwd('onProjectNameChange'),
        onEditProjectNameStart: fwd('onEditProjectNameStart'),
        onEditProjectNameEnd: fwd('onEditProjectNameEnd'),
        onLeftToolbarDockChange: fwd('onLeftToolbarDockChange'),
        onRefreshProjectList: fwd('onRefreshProjectList'),
        onOpenProjectFromSwitcher: fwd('onOpenProjectFromSwitcher'),
        onCreateNewCanvasFromSwitcher: fwd('onCreateNewCanvasFromSwitcher'),
        onOpenSettings: fwd('onOpenSettings'),
        onOpenConsole: fwd('onOpenConsole'),
        onOpenStorageManage: fwd('onOpenStorageManage'),
        onDownloadSelected: fwd('onDownloadSelected'),
        onCanvasGridToggle: fwd('onCanvasGridToggle'),
        onCanvasGridSpacingChange: fwd('onCanvasGridSpacingChange'),
        onCanvasGridDotSizeChange: fwd('onCanvasGridDotSizeChange'),
        onCanvasSnapToggle: fwd('onCanvasSnapToggle'),
        onFollowDownstreamOnDragToggle: fwd('onFollowDownstreamOnDragToggle'),
        onCanvasMinimapToggle: fwd('onCanvasMinimapToggle'),
        onCanvasMinimapDockChange: fwd('onCanvasMinimapDockChange'),
        onShowAllCanvasConnectionsToggle: fwd('onShowAllCanvasConnectionsToggle'),
        onConnectionHitWidthChange: fwd('onConnectionHitWidthChange'),
        onHideAllInputImagePreviewsToggle: fwd('onHideAllInputImagePreviewsToggle'),
        onAlignmentGuidesToggle: fwd('onAlignmentGuidesToggle'),
        onLocateAnimationMaxNodesChange: fwd('onLocateAnimationMaxNodesChange'),
        onCanvasBgGlowToggle: fwd('onCanvasBgGlowToggle'),
        onNodeDeleteButtonToggle: fwd('onNodeDeleteButtonToggle'),
        onEnableConnectWireTiltToggle: fwd('onEnableConnectWireTiltToggle'),
        onEnableConnectWireMarqueeToggle: fwd('onEnableConnectWireMarqueeToggle'),
        onEnableGenerationConnectionFlowToggle: fwd('onEnableGenerationConnectionFlowToggle'),
        onGenerationConnectionFlowModeChange: fwd('onGenerationConnectionFlowModeChange') as TopNavbarActions['onGenerationConnectionFlowModeChange'],
        onConnectionFlowSettingsChange: fwd('onConnectionFlowSettingsChange') as TopNavbarActions['onConnectionFlowSettingsChange'],
        onEnableGenerationNodeAnimationToggle: fwd('onEnableGenerationNodeAnimationToggle'),
        onGenerationNodeAnimationModeChange: fwd('onGenerationNodeAnimationModeChange') as TopNavbarActions['onGenerationNodeAnimationModeChange'],
        onCanvasGenerationTimerToggle: fwd('onCanvasGenerationTimerToggle'),
        onConnectionLineStrokeWidthChange: fwd('onConnectionLineStrokeWidthChange'),
        onConnectionLineOpacityPercentChange: fwd('onConnectionLineOpacityPercentChange'),
        onConnectionLineColorChange: fwd('onConnectionLineColorChange'),
    } as TopNavbarActions;
}
