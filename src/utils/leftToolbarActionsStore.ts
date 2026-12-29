/**
 * LeftToolbar 动作注册表。
 *
 * 与 topNavbarActionsStore 同构：LeftToolbar 是 memo 组件，但 App 一直传内联箭头函数，
 * 每次 App 重渲染回调引用都变 → 浅比较恒失败 → 工具栏被画布拖拽/缩放等高频操作反复拖着重渲染。
 *
 * App 首帧通过 registerLeftToolbarActions 注册一个「永久稳定的转发壳」，之后每次 render 只把
 * 最新实现写进 latestRef.current（ref 赋值，零渲染成本，不通知订阅者）；LeftToolbar 通过
 * useLeftToolbarActions 拿到稳定壳，调用时转发到最新实现。
 */
import { useSyncExternalStore, type MouseEvent as ReactMouseEvent } from 'react';

export interface LeftToolbarActions {
    onToggleCollapsed?: () => void;
    onSetActiveTool: (tool: string) => void;
    onToggleHistory: (e?: ReactMouseEvent) => void;
    onToggleCharacters: (e?: ReactMouseEvent) => void;
    onToggleKlingSubjects?: (e?: ReactMouseEvent) => void;
    onToggleRhAppLibrary?: (e?: ReactMouseEvent) => void;
    onToggleProjectPanel?: (e?: ReactMouseEvent) => void;
    onTogglePoseLibrary?: (e?: ReactMouseEvent) => void;
    /** 生产中心暂不在侧边工具栏展示，仍保留给画布入口 / 动作总线 */
    onToggleProductionCenter?: (e?: ReactMouseEvent) => void;
    onToggleProjectMemory?: (e?: ReactMouseEvent) => void;
    /** Chat 由画布 Orb 开关；工具栏当前无入口，保留给同一动作总线 */
    onToggleChat?: (e?: ReactMouseEvent) => void;
    onToggleTextTool?: (e?: ReactMouseEvent) => void;
    onToggleDoodleTool?: (e?: ReactMouseEvent) => void;
    onSaveProject: () => void;
    onLoadProject: () => void;
    onImportWorkflow: () => void;
    onOpenSkillToWorkflow?: () => void;
    onToggleAlignPanel: () => void;
    onCategorizedExport?: () => void;
    onCreateNodeAtCanvasCenter?: (type: string) => void;
}

let registered: LeftToolbarActions | null = null;
const listeners = new Set<() => void>();

function emit(): void {
    listeners.forEach((l) => l());
}

export function registerLeftToolbarActions(actions: LeftToolbarActions): LeftToolbarActions {
    registered = actions;
    emit();
    return actions;
}

export function getLeftToolbarActions(): LeftToolbarActions | null {
    return registered;
}

export function subscribeLeftToolbarActions(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

/** 仅 LeftToolbar 等轻量子树订阅；引用稳定（注册一次后不变），不会引起多余重渲染 */
export function useLeftToolbarActions(): LeftToolbarActions | null {
    return useSyncExternalStore(subscribeLeftToolbarActions, getLeftToolbarActions, getLeftToolbarActions);
}

/** 创建永久稳定的转发壳：所有方法转发到 latestRef.current（App 每次 render 更新的最新实现） */
export function createLeftToolbarActionsForwarder(
    latestRef: { current: LeftToolbarActions | null },
): LeftToolbarActions {
    const fwd = (key: keyof LeftToolbarActions) =>
        (...args: unknown[]): unknown => {
            const impl = latestRef.current?.[key] as unknown as
                | ((...a: unknown[]) => unknown)
                | undefined;
            return impl?.(...args);
        };
    return {
        onToggleCollapsed: fwd('onToggleCollapsed'),
        onSetActiveTool: fwd('onSetActiveTool'),
        onToggleHistory: fwd('onToggleHistory'),
        onToggleCharacters: fwd('onToggleCharacters'),
        onToggleKlingSubjects: fwd('onToggleKlingSubjects'),
        onToggleRhAppLibrary: fwd('onToggleRhAppLibrary'),
        onToggleProjectPanel: fwd('onToggleProjectPanel'),
        onTogglePoseLibrary: fwd('onTogglePoseLibrary'),
        onToggleProductionCenter: fwd('onToggleProductionCenter'),
        onToggleProjectMemory: fwd('onToggleProjectMemory'),
        onToggleChat: fwd('onToggleChat'),
        onToggleTextTool: fwd('onToggleTextTool'),
        onToggleDoodleTool: fwd('onToggleDoodleTool'),
        onSaveProject: fwd('onSaveProject'),
        onLoadProject: fwd('onLoadProject'),
        onImportWorkflow: fwd('onImportWorkflow'),
        onOpenSkillToWorkflow: fwd('onOpenSkillToWorkflow'),
        onToggleAlignPanel: fwd('onToggleAlignPanel'),
        onCategorizedExport: fwd('onCategorizedExport'),
        onCreateNodeAtCanvasCenter: fwd('onCreateNodeAtCanvasCenter'),
    } as LeftToolbarActions;
}
